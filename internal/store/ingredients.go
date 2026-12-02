package store

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// ensureIngredientsBackfill dynamically migrates all existing distinct ingredients/seasonings
// already used in dish_ingredients into each space's canonical ingredients catalog.
func (s *Store) ensureIngredientsBackfill() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// For each space + lower(name), pick the most frequent (kind, unit) pair, tie-breaking by earliest id.
	rows, err := tx.Query(
		`SELECT
			COALESCE(d.space_id, 0) AS space_id,
			TRIM(di.name) AS clean_name,
			di.kind,
			TRIM(di.unit) AS clean_unit,
			COUNT(*) AS cnt,
			MIN(di.id) AS first_id
		 FROM dish_ingredients di
		 JOIN dishes d ON d.id = di.dish_id
		 WHERE TRIM(di.name) != ''
		 GROUP BY COALESCE(d.space_id, 0), LOWER(TRIM(di.name)), di.kind, TRIM(di.unit)
		 ORDER BY space_id ASC, LOWER(TRIM(di.name)) ASC, cnt DESC, first_id ASC`,
	)
	if err != nil {
		return err
	}

	type candidate struct {
		spaceID int64
		name    string
		kind    string
		unit    string
	}
	seen := make(map[string]bool)
	var chosen []candidate
	for rows.Next() {
		var c candidate
		var cnt int
		var firstID int64
		if err := rows.Scan(&c.spaceID, &c.name, &c.kind, &c.unit, &cnt, &firstID); err != nil {
			rows.Close()
			return err
		}
		key := ingredientSpaceKey(c.spaceID, c.name)
		if seen[key] {
			continue
		}
		seen[key] = true
		chosen = append(chosen, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, c := range chosen {
		if _, err := ensureIngredientTx(tx, c.spaceID, c.name, c.kind, c.unit); err != nil {
			return err
		}
	}

	return tx.Commit()
}

func ingredientSpaceKey(spaceID int64, name string) string {
	return strconv.FormatInt(spaceID, 10) + "\x00" + strings.ToLower(strings.TrimSpace(name))
}

func normalizeIngredientKind(kind string) string {
	if kind == model.KindSeasoning {
		return model.KindSeasoning
	}
	return model.KindIngredient
}

func normalizeIngredientUnit(unit string) string {
	u := strings.TrimSpace(unit)
	if u == "" {
		return "适量"
	}
	return u
}

// ensureIngredientTx ensures a canonical ingredient exists in spaceID (case-insensitively).
// If it already exists, the existing canonical record is returned without duplicating.
// If it does not exist, it is created automatically along with its unit.
func ensureIngredientTx(tx *sql.Tx, spaceID int64, rawName, rawKind, rawUnit string) (model.Ingredient, error) {
	name := strings.TrimSpace(rawName)
	if name == "" {
		return model.Ingredient{}, nil
	}
	kind := normalizeIngredientKind(rawKind)
	unit := normalizeIngredientUnit(rawUnit)

	var existing model.Ingredient
	err := tx.QueryRow(
		`SELECT id, space_id, name, kind, unit
		 FROM ingredients
		 WHERE space_id = ? AND name = ? COLLATE NOCASE
		 LIMIT 1`,
		spaceID, name,
	).Scan(&existing.ID, &existing.SpaceID, &existing.Name, &existing.Kind, &existing.Unit)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return model.Ingredient{}, err
	}

	if err := ensureUnitTx(tx, spaceID, unit); err != nil {
		return model.Ingredient{}, err
	}

	now := time.Now().UTC()
	res, err := tx.Exec(
		`INSERT INTO ingredients (space_id, name, kind, unit, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		spaceID, name, kind, unit, now, now,
	)
	if err != nil {
		return model.Ingredient{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.Ingredient{}, err
	}
	return model.Ingredient{
		ID:      id,
		SpaceID: spaceID,
		Name:    name,
		Kind:    kind,
		Unit:    unit,
	}, nil
}

// ListIngredients returns all canonical ingredients in spaceID ordered by usage frequency.
func (s *Store) ListIngredients(spaceID int64) ([]model.Ingredient, error) {
	rows, err := s.db.Query(
		`SELECT
			i.id,
			i.space_id,
			i.name,
			i.kind,
			i.unit,
			COALESCE(u.cnt, 0) AS usage_count
		 FROM ingredients i
		 LEFT JOIN (
			SELECT LOWER(TRIM(di.name)) AS lname, COUNT(*) AS cnt
			FROM dish_ingredients di
			JOIN dishes d ON d.id = di.dish_id
			WHERE d.space_id = ?
			GROUP BY LOWER(TRIM(di.name))
		 ) u ON u.lname = LOWER(TRIM(i.name))
		 WHERE i.space_id = ?
		 ORDER BY usage_count DESC, i.updated_at DESC, i.id ASC`,
		spaceID, spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.Ingredient, 0)
	for rows.Next() {
		var item model.Ingredient
		if err := rows.Scan(&item.ID, &item.SpaceID, &item.Name, &item.Kind, &item.Unit, &item.UsageCount); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// CreateIngredient inserts a new canonical ingredient in spaceID, or returns the existing one if matched.
func (s *Store) CreateIngredient(spaceID int64, rawName, rawKind, rawUnit string) (model.Ingredient, bool, error) {
	name := strings.TrimSpace(rawName)
	kind := normalizeIngredientKind(rawKind)
	unit := normalizeIngredientUnit(rawUnit)

	tx, err := s.db.Begin()
	if err != nil {
		return model.Ingredient{}, false, err
	}
	defer tx.Rollback()

	var existing model.Ingredient
	err = tx.QueryRow(
		`SELECT id, space_id, name, kind, unit
		 FROM ingredients
		 WHERE space_id = ? AND name = ? COLLATE NOCASE
		 LIMIT 1`,
		spaceID, name,
	).Scan(&existing.ID, &existing.SpaceID, &existing.Name, &existing.Kind, &existing.Unit)
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return model.Ingredient{}, false, err
	}

	if err := ensureUnitTx(tx, spaceID, unit); err != nil {
		return model.Ingredient{}, false, err
	}

	now := time.Now().UTC()
	res, err := tx.Exec(
		`INSERT INTO ingredients (space_id, name, kind, unit, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		spaceID, name, kind, unit, now, now,
	)
	if err != nil {
		return model.Ingredient{}, false, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.Ingredient{}, false, err
	}
	if err := tx.Commit(); err != nil {
		return model.Ingredient{}, false, err
	}
	return model.Ingredient{
		ID:      id,
		SpaceID: spaceID,
		Name:    name,
		Kind:    kind,
		Unit:    unit,
	}, true, nil
}

// DeleteIngredient removes an ingredient from spaceID's catalog (existing dish rows remain untouched).
func (s *Store) DeleteIngredient(spaceID, ingredientID int64) error {
	res, err := s.db.Exec(`DELETE FROM ingredients WHERE id = ? AND space_id = ?`, ingredientID, spaceID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
