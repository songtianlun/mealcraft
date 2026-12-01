package store

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"

	"github.com/songtianlun/mealcraft/internal/auth"
)

var (
	ErrNotFound         = errors.New("record not found")
	ErrConflict         = errors.New("record already exists")
	ErrForbidden        = errors.New("forbidden")
	ErrRegistrationOff  = errors.New("registration is disabled")
	ErrInviteRequired   = errors.New("invite code is required")
	ErrInviteInvalid    = errors.New("invite code is invalid or expired")
	ErrLastAdmin        = errors.New("cannot remove or demote the last admin")
	ErrCannotDeleteSelf = errors.New("cannot delete your own account")
)

// Store wraps SQLite persistence for MealCraft.
type Store struct {
	db *sql.DB
}

// Open initializes the SQLite database inside dataDir (or ":memory:" for tests).
func Open(dataDir string) (*Store, error) {
	var dsn string
	if dataDir == ":memory:" {
		dsn = "file:mealcraft_mem?mode=memory&cache=shared&_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)"
	} else {
		if err := os.MkdirAll(dataDir, 0o755); err != nil {
			return nil, fmt.Errorf("create data dir: %w", err)
		}
		dbPath := filepath.Join(dataDir, "mealcraft.db")
		dsn = fmt.Sprintf("file:%s?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)", dbPath)
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// SQLite handles concurrent readers best with single writer / bounded pool.
	db.SetMaxOpenConns(1)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}

	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}
	return s, nil
}

// Close shuts down the database connection.
func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	username TEXT NOT NULL UNIQUE COLLATE NOCASE,
	display_name TEXT NOT NULL DEFAULT '',
	password_hash TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'user',
	disabled INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invite_codes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	code TEXT NOT NULL UNIQUE COLLATE NOCASE,
	note TEXT NOT NULL DEFAULT '',
	created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	max_uses INTEGER NOT NULL DEFAULT 1,
	used_count INTEGER NOT NULL DEFAULT 0,
	expires_at DATETIME,
	revoked INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dishes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	category TEXT NOT NULL DEFAULT '其他',
	meal_types TEXT NOT NULL DEFAULT '["lunch","dinner"]',
	notes TEXT NOT NULL DEFAULT '',
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dishes_user_id ON dishes(user_id);

CREATE TABLE IF NOT EXISTS dish_ingredients (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'ingredient',
	quantity REAL NOT NULL DEFAULT 0,
	unit TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_dish_ingredients_dish_id ON dish_ingredients(dish_id);

CREATE TABLE IF NOT EXISTS meal_plans (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	start_date TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'draft',
	slots_json TEXT NOT NULL DEFAULT '[]',
	confirmed_at DATETIME,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_meal_plans_user_id ON meal_plans(user_id);

CREATE TABLE IF NOT EXISTS meal_plan_items (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	plan_id INTEGER NOT NULL REFERENCES meal_plans(id) ON DELETE CASCADE,
	day_of_week INTEGER NOT NULL,
	meal_type TEXT NOT NULL,
	dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
	servings REAL NOT NULL DEFAULT 1,
	position INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_meal_plan_items_plan_id ON meal_plan_items(plan_id);

CREATE TABLE IF NOT EXISTS plan_grocery_checks (
	plan_id INTEGER NOT NULL REFERENCES meal_plans(id) ON DELETE CASCADE,
	item_key TEXT NOT NULL,
	checked INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (plan_id, item_key)
);
`
	if _, err := s.db.Exec(schema); err != nil {
		return err
	}

	// Ensure default settings exist without overwriting existing choices.
	defaults := map[string]string{
		"allow_registration":        "false",
		"allow_invite_registration": "true",
	}
	for k, v := range defaults {
		if _, err := s.db.Exec(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`, k, v); err != nil {
			return err
		}
	}
	return nil
}

// EnsureJWTSecret returns the configured JWT secret, or loads/generates one persisted in SQLite.
func (s *Store) EnsureJWTSecret(override string) (string, error) {
	if override != "" {
		return override, nil
	}
	var secret string
	err := s.db.QueryRow(`SELECT value FROM settings WHERE key = 'jwt_secret'`).Scan(&secret)
	if err == nil && secret != "" {
		return secret, nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	secret, err = auth.GenerateRandomHex(32)
	if err != nil {
		return "", err
	}
	if _, err := s.db.Exec(`INSERT OR REPLACE INTO settings (key, value) VALUES ('jwt_secret', ?)`, secret); err != nil {
		return "", err
	}
	return secret, nil
}
