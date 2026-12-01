package store

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// DefaultUnits are seeded as built-in global units (space_id = 0) on startup.
var DefaultUnits = []string{
	"个", "g", "kg", "ml", "L", "勺", "瓣", "根", "片", "块", "盒", "条", "把", "适量",
}

// ensureUnitsBackfill seeds built-in units and dynamically migrates all existing units
// already used in dish_ingredients so they are immediately available in the dropdown.
func (s *Store) ensureUnitsBackfill() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	now := time.Now().UTC()
	for idx, u := range DefaultUnits {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO units (space_id, name, sort_order, created_at) VALUES (0, ?, ?, ?)`,
			u, idx+1, now,
		); err != nil {
			return err
		}
	}

	// Dynamically migrate every distinct non-empty unit already present in dish_ingredients.
	rows, err := tx.Query(
		`SELECT DISTINCT COALESCE(d.space_id, 0), TRIM(di.unit)
		 FROM dish_ingredients di
		 JOIN dishes d ON d.id = di.dish_id
		 WHERE TRIM(di.unit) != ''`,
	)
	if err != nil {
		return err
	}
	type pair struct {
		spaceID int64
		name    string
	}
	var pairs []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.spaceID, &p.name); err != nil {
			rows.Close()
			return err
		}
		pairs = append(pairs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, p := range pairs {
		if err := ensureUnitTx(tx, p.spaceID, p.name); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// ensureUnitTx inserts a unit for spaceID if it does not already exist globally (space_id=0) or in spaceID.
func ensureUnitTx(tx *sql.Tx, spaceID int64, rawName string) error {
	name := strings.TrimSpace(rawName)
	if name == "" {
		return nil
	}
	var exists int
	err := tx.QueryRow(
		`SELECT 1 FROM units WHERE (space_id = 0 OR space_id = ?) AND name = ? COLLATE NOCASE LIMIT 1`,
		spaceID, name,
	).Scan(&exists)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	_, err = tx.Exec(
		`INSERT OR IGNORE INTO units (space_id, name, sort_order, created_at) VALUES (?, ?, 200, ?)`,
		spaceID, name, time.Now().UTC(),
	)
	return err
}

// ListUnits returns all built-in units plus custom/migrated units belonging to spaceID.
func (s *Store) ListUnits(spaceID int64) ([]model.Unit, error) {
	rows, err := s.db.Query(
		`SELECT id, space_id, name
		 FROM units
		 WHERE space_id = 0 OR space_id = ?
		 ORDER BY sort_order ASC, id ASC`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	seen := make(map[string]bool)
	out := make([]model.Unit, 0)
	for rows.Next() {
		var u model.Unit
		if err := rows.Scan(&u.ID, &u.SpaceID, &u.Name); err != nil {
			return nil, err
		}
		key := strings.ToLower(strings.TrimSpace(u.Name))
		if seen[key] {
			continue
		}
		seen[key] = true
		u.Builtin = u.SpaceID == 0
		out = append(out, u)
	}
	return out, rows.Err()
}

// CreateUnit adds a custom unit to spaceID, or returns the existing matching unit if already available.
func (s *Store) CreateUnit(spaceID int64, rawName string) (model.Unit, bool, error) {
	name := strings.TrimSpace(rawName)
	var existing model.Unit
	err := s.db.QueryRow(
		`SELECT id, space_id, name FROM units
		 WHERE (space_id = 0 OR space_id = ?) AND name = ? COLLATE NOCASE
		 ORDER BY space_id ASC LIMIT 1`,
		spaceID, name,
	).Scan(&existing.ID, &existing.SpaceID, &existing.Name)
	if err == nil {
		existing.Builtin = existing.SpaceID == 0
		return existing, false, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return model.Unit{}, false, err
	}

	res, err := s.db.Exec(
		`INSERT INTO units (space_id, name, sort_order, created_at) VALUES (?, ?, 200, ?)`,
		spaceID, name, time.Now().UTC(),
	)
	if err != nil {
		return model.Unit{}, false, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.Unit{}, false, err
	}
	return model.Unit{
		ID:      id,
		SpaceID: spaceID,
		Name:    name,
		Builtin: false,
	}, true, nil
}

// DeleteUnit deletes a custom unit belonging to spaceID (built-in global units cannot be deleted).
func (s *Store) DeleteUnit(spaceID, unitID int64) error {
	var ownerSpace int64
	err := s.db.QueryRow(`SELECT space_id FROM units WHERE id = ?`, unitID).Scan(&ownerSpace)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if ownerSpace == 0 {
		return ErrForbidden
	}
	if ownerSpace != spaceID {
		return ErrNotFound
	}
	_, err = s.db.Exec(`DELETE FROM units WHERE id = ? AND space_id = ?`, unitID, spaceID)
	return err
}
