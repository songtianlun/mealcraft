package store

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/model"
)

var (
	ErrNotFound              = errors.New("record not found")
	ErrConflict              = errors.New("record already exists")
	ErrForbidden             = errors.New("forbidden")
	ErrRegistrationOff       = errors.New("registration is disabled")
	ErrInviteRequired        = errors.New("invite code is required")
	ErrInviteInvalid         = errors.New("invite code is invalid or expired")
	ErrLastAdmin             = errors.New("cannot remove or demote the last admin")
	ErrCannotDeleteSelf      = errors.New("cannot delete your own account")
	ErrDefaultSpaceProtected = errors.New("default or global space cannot be deleted")
	ErrAlreadyMember         = errors.New("user is already a member of this space")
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
	last_space_id INTEGER,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS spaces (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'custom',
	description TEXT NOT NULL DEFAULT '',
	owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
	is_default INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_spaces_kind ON spaces(kind);
CREATE INDEX IF NOT EXISTS idx_spaces_owner_id ON spaces(owner_id);

CREATE TABLE IF NOT EXISTS space_members (
	space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	role TEXT NOT NULL DEFAULT 'viewer',
	joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (space_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_space_members_user_id ON space_members(user_id);

CREATE TABLE IF NOT EXISTS space_invitations (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
	invited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	invitee_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
	code TEXT UNIQUE COLLATE NOCASE,
	role TEXT NOT NULL DEFAULT 'viewer',
	status TEXT NOT NULL DEFAULT 'pending',
	max_uses INTEGER NOT NULL DEFAULT 1,
	used_count INTEGER NOT NULL DEFAULT 0,
	expires_at DATETIME,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_space_invitations_space_id ON space_invitations(space_id);
CREATE INDEX IF NOT EXISTS idx_space_invitations_invitee ON space_invitations(invitee_user_id);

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
	space_id INTEGER NOT NULL DEFAULT 0,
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
	space_id INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS units (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL DEFAULT 0,
	name TEXT NOT NULL,
	sort_order INTEGER NOT NULL DEFAULT 100,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE(space_id, name COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_units_space_id ON units(space_id);

CREATE TABLE IF NOT EXISTS ingredients (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL DEFAULT 0,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'ingredient',
	unit TEXT NOT NULL DEFAULT 'g',
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE(space_id, name COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_ingredients_space_id ON ingredients(space_id);

CREATE TABLE IF NOT EXISTS meal_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL DEFAULT 0,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	log_date TEXT NOT NULL,
	meal_type TEXT NOT NULL DEFAULT 'lunch',
	title TEXT NOT NULL DEFAULT '',
	dish_ids TEXT NOT NULL DEFAULT '[]',
	notes TEXT NOT NULL DEFAULT '',
	images TEXT NOT NULL DEFAULT '[]',
	eaten_at TEXT NOT NULL DEFAULT '',
	eaten_at_source TEXT NOT NULL DEFAULT '',
	diner_ids TEXT NOT NULL DEFAULT '[]',
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_meal_logs_space_date ON meal_logs(space_id, log_date);

CREATE TABLE IF NOT EXISTS mail_policies (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	enabled INTEGER NOT NULL DEFAULT 0,
	weekday INTEGER NOT NULL DEFAULT 6,
	send_time TEXT NOT NULL DEFAULT '20:00',
	recipient_mode TEXT NOT NULL DEFAULT 'all',
	recipient_user_ids TEXT NOT NULL DEFAULT '[]',
	extra_emails TEXT NOT NULL DEFAULT '[]',
	last_run_at DATETIME,
	last_status TEXT NOT NULL DEFAULT '',
	last_error TEXT NOT NULL DEFAULT '',
	updated_by INTEGER,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE(space_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_mail_policies_enabled ON mail_policies(enabled);

CREATE TABLE IF NOT EXISTS mail_logs (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	space_id INTEGER NOT NULL DEFAULT 0,
	policy_id INTEGER NOT NULL DEFAULT 0,
	plan_id INTEGER NOT NULL DEFAULT 0,
	kind TEXT NOT NULL,
	trigger TEXT NOT NULL DEFAULT 'manual',
	status TEXT NOT NULL,
	subject TEXT NOT NULL DEFAULT '',
	recipients TEXT NOT NULL DEFAULT '[]',
	error TEXT NOT NULL DEFAULT '',
	dedupe_key TEXT NOT NULL DEFAULT '',
	attempt INTEGER NOT NULL DEFAULT 1,
	duration_ms INTEGER NOT NULL DEFAULT 0,
	triggered_by INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mail_logs_created ON mail_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_mail_logs_space ON mail_logs(space_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mail_logs_dedupe ON mail_logs(dedupe_key);
`
	if _, err := s.db.Exec(schema); err != nil {
		return err
	}

	// Idempotent column additions for upgrades from pre-spaces databases.
	if err := s.ensureColumn("users", "last_space_id", "INTEGER"); err != nil {
		return err
	}
	if err := s.ensureColumn("dishes", "space_id", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if err := s.ensureColumn("dishes", "image_url", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return err
	}
	if err := s.ensureColumn("dishes", "source", "TEXT NOT NULL DEFAULT 'homemade'"); err != nil {
		return err
	}
	if err := s.ensureColumn("dishes", "shop", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return err
	}
	if err := s.ensureColumn("users", "email", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return err
	}
	if err := s.ensureColumn("meal_plans", "space_id", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	// Who last edited a meal log; 0 for rows written before this column existed.
	if err := s.ensureColumn("meal_logs", "updated_by", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if err := s.ensureColumn("meal_logs", "eaten_at_source", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return err
	}
	if err := s.ensureColumn("meal_logs", "diner_ids", "TEXT NOT NULL DEFAULT '[]'"); err != nil {
		return err
	}
	if _, err := s.db.Exec(`CREATE INDEX IF NOT EXISTS idx_dishes_space_id ON dishes(space_id)`); err != nil {
		return err
	}
	if _, err := s.db.Exec(`CREATE INDEX IF NOT EXISTS idx_meal_plans_space_id ON meal_plans(space_id)`); err != nil {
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

	if err := s.ensureSpacesBackfill(); err != nil {
		return err
	}
	if err := s.ensureUnitsBackfill(); err != nil {
		return err
	}
	return s.ensureIngredientsBackfill()
}

func (s *Store) ensureColumn(table, col, colDef string) error {
	rows, err := s.db.Query(fmt.Sprintf(`PRAGMA table_info(%s)`, table))
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull int
		var dflt sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return err
		}
		if name == col {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	_, err = s.db.Exec(fmt.Sprintf(`ALTER TABLE %s ADD COLUMN %s %s`, table, col, colDef))
	return err
}

// ensureSpacesBackfill guarantees the global family space exists and every existing user
// has their personal default space, global membership, backfilled dishes/plans, and last_space_id.
func (s *Store) ensureSpacesBackfill() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	globalSpaceID, err := ensureGlobalSpaceTx(tx)
	if err != nil {
		return err
	}

	type userRow struct {
		id          int64
		username    string
		displayName string
		role        string
		lastSpaceID sql.NullInt64
	}
	rows, err := tx.Query(`SELECT id, username, display_name, role, last_space_id FROM users ORDER BY id ASC`)
	if err != nil {
		return err
	}
	var users []userRow
	for rows.Next() {
		var u userRow
		if err := rows.Scan(&u.id, &u.username, &u.displayName, &u.role, &u.lastSpaceID); err != nil {
			rows.Close()
			return err
		}
		users = append(users, u)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, u := range users {
		personalID, err := ensureUserSpacesTx(tx, globalSpaceID, u.id, u.displayName, u.username, u.role == model.RoleAdmin)
		if err != nil {
			return err
		}
		// Backfill legacy dishes and meal plans that have space_id = 0 into the user's personal default space.
		if _, err := tx.Exec(`UPDATE dishes SET space_id = ? WHERE user_id = ? AND space_id = 0`, personalID, u.id); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE meal_plans SET space_id = ? WHERE user_id = ? AND space_id = 0`, personalID, u.id); err != nil {
			return err
		}
		if !u.lastSpaceID.Valid || u.lastSpaceID.Int64 <= 0 {
			if _, err := tx.Exec(`UPDATE users SET last_space_id = ? WHERE id = ?`, personalID, u.id); err != nil {
				return err
			}
		}
	}

	return tx.Commit()
}

func ensureGlobalSpaceTx(tx *sql.Tx) (int64, error) {
	var id int64
	err := tx.QueryRow(`SELECT id FROM spaces WHERE kind = ? ORDER BY id ASC LIMIT 1`, model.SpaceKindGlobal).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	now := time.Now().UTC()
	res, err := tx.Exec(
		`INSERT INTO spaces (name, kind, description, owner_id, is_default, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?)`,
		"家庭共享空间", model.SpaceKindGlobal, "全局共享的家庭菜品库与日常菜谱空间", now, now,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func ensureUserSpacesTx(tx *sql.Tx, globalSpaceID, userID int64, displayName, username string, isAdmin bool) (int64, error) {
	now := time.Now().UTC()

	// 1. Ensure membership in the global family space.
	globalRole := model.SpaceRoleEditor
	if isAdmin {
		globalRole = model.SpaceRoleOwner
	}
	if _, err := tx.Exec(
		`INSERT OR IGNORE INTO space_members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`,
		globalSpaceID, userID, globalRole, now,
	); err != nil {
		return 0, err
	}

	// If global space has no owner yet and this user is admin, record them as owner.
	if isAdmin {
		_, _ = tx.Exec(`UPDATE spaces SET owner_id = ? WHERE id = ? AND owner_id IS NULL`, userID, globalSpaceID)
	}

	// 2. Ensure personal default space exists for this user.
	var personalID int64
	err := tx.QueryRow(
		`SELECT id FROM spaces WHERE kind = ? AND owner_id = ? ORDER BY id ASC LIMIT 1`,
		model.SpaceKindPersonal, userID,
	).Scan(&personalID)
	if errors.Is(err, sql.ErrNoRows) {
		label := displayName
		if label == "" {
			label = username
		}
		res, err := tx.Exec(
			`INSERT INTO spaces (name, kind, description, owner_id, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)`,
			label+" 的默认空间", model.SpaceKindPersonal, "个人默认菜谱空间", userID, now, now,
		)
		if err != nil {
			return 0, err
		}
		personalID, err = res.LastInsertId()
		if err != nil {
			return 0, err
		}
	} else if err != nil {
		return 0, err
	}

	if _, err := tx.Exec(
		`INSERT OR IGNORE INTO space_members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`,
		personalID, userID, model.SpaceRoleOwner, now,
	); err != nil {
		return 0, err
	}

	return personalID, nil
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
