package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// ListPlans returns all meal plans inside a space (including item summaries).
func (s *Store) ListPlans(spaceID int64) ([]model.MealPlan, error) {
	rows, err := s.db.Query(
		`SELECT id, user_id, space_id, title, start_date, status, slots_json, confirmed_at, created_at, updated_at
		 FROM meal_plans WHERE space_id = ? ORDER BY created_at DESC, id DESC`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	plans := make([]model.MealPlan, 0)
	for rows.Next() {
		var p model.MealPlan
		var slotsJSON string
		var confirmed sql.NullTime
		if err := rows.Scan(&p.ID, &p.UserID, &p.SpaceID, &p.Title, &p.StartDate, &p.Status, &slotsJSON, &confirmed, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(slotsJSON), &p.Slots)
		if p.Slots == nil {
			p.Slots = make([]model.SlotConfig, 0)
		}
		if confirmed.Valid {
			t := confirmed.Time
			p.ConfirmedAt = &t
		}
		p.Items = make([]model.PlanItem, 0)
		plans = append(plans, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range plans {
		items, err := s.loadPlanItems(plans[i].ID)
		if err != nil {
			return nil, err
		}
		plans[i].Items = items
	}
	return plans, nil
}

// GetPlan returns a full meal plan inside spaceID including items, dish ingredients, and grocery check states.
func (s *Store) GetPlan(spaceID, planID int64) (model.MealPlan, map[string]bool, error) {
	var p model.MealPlan
	var slotsJSON string
	var confirmed sql.NullTime
	err := s.db.QueryRow(
		`SELECT id, user_id, space_id, title, start_date, status, slots_json, confirmed_at, created_at, updated_at
		 FROM meal_plans WHERE id = ? AND space_id = ?`,
		planID, spaceID,
	).Scan(&p.ID, &p.UserID, &p.SpaceID, &p.Title, &p.StartDate, &p.Status, &slotsJSON, &confirmed, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return p, nil, ErrNotFound
		}
		return p, nil, err
	}
	_ = json.Unmarshal([]byte(slotsJSON), &p.Slots)
	if p.Slots == nil {
		p.Slots = make([]model.SlotConfig, 0)
	}
	if confirmed.Valid {
		t := confirmed.Time
		p.ConfirmedAt = &t
	}

	items, err := s.loadPlanItems(planID)
	if err != nil {
		return p, nil, err
	}
	p.Items = items

	checks, err := s.loadGroceryChecks(planID)
	if err != nil {
		return p, nil, err
	}
	return p, checks, nil
}

// CreatePlan creates a meal plan inside spaceID with its configured slots and generated items.
func (s *Store) CreatePlan(userID, spaceID int64, title, startDate string, slots []model.SlotConfig, items []model.PlanItem) (model.MealPlan, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		title = "本周菜谱规划"
	}
	slotsJSON, _ := json.Marshal(slots)
	now := time.Now().UTC()

	tx, err := s.db.Begin()
	if err != nil {
		return model.MealPlan{}, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`INSERT INTO meal_plans (user_id, space_id, title, start_date, status, slots_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		userID, spaceID, title, strings.TrimSpace(startDate), model.PlanDraft, string(slotsJSON), now, now,
	)
	if err != nil {
		return model.MealPlan{}, err
	}
	planID, err := res.LastInsertId()
	if err != nil {
		return model.MealPlan{}, err
	}

	for _, it := range items {
		servings := it.Servings
		if servings <= 0 {
			servings = 1
		}
		if _, err := tx.Exec(
			`INSERT INTO meal_plan_items (plan_id, day_of_week, meal_type, dish_id, servings, position) VALUES (?, ?, ?, ?, ?, ?)`,
			planID, it.DayOfWeek, it.MealType, it.DishID, servings, it.Position,
		); err != nil {
			return model.MealPlan{}, err
		}
	}

	if err := tx.Commit(); err != nil {
		return model.MealPlan{}, err
	}

	p, _, err := s.GetPlan(spaceID, planID)
	return p, err
}

// ReplacePlanItems updates a plan's title/slots/items within spaceID.
func (s *Store) ReplacePlanItems(spaceID, planID int64, title *string, slots []model.SlotConfig, items []model.PlanItem, resetToDraft bool) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var curTitle, curStatus, curSlots string
	if err := tx.QueryRow(`SELECT title, status, slots_json FROM meal_plans WHERE id = ? AND space_id = ?`, planID, spaceID).Scan(&curTitle, &curStatus, &curSlots); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	nextTitle := curTitle
	if title != nil && strings.TrimSpace(*title) != "" {
		nextTitle = strings.TrimSpace(*title)
	}
	nextSlots := curSlots
	if slots != nil {
		b, _ := json.Marshal(slots)
		nextSlots = string(b)
	}
	nextStatus := curStatus
	if resetToDraft {
		nextStatus = model.PlanDraft
	}

	now := time.Now().UTC()
	if resetToDraft {
		if _, err := tx.Exec(
			`UPDATE meal_plans SET title = ?, slots_json = ?, status = ?, confirmed_at = NULL, updated_at = ? WHERE id = ? AND space_id = ?`,
			nextTitle, nextSlots, nextStatus, now, planID, spaceID,
		); err != nil {
			return err
		}
	} else {
		if _, err := tx.Exec(
			`UPDATE meal_plans SET title = ?, slots_json = ?, updated_at = ? WHERE id = ? AND space_id = ?`,
			nextTitle, nextSlots, now, planID, spaceID,
		); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(`DELETE FROM meal_plan_items WHERE plan_id = ?`, planID); err != nil {
		return err
	}
	for idx, it := range items {
		servings := it.Servings
		if servings <= 0 {
			servings = 1
		}
		pos := it.Position
		if pos == 0 {
			pos = idx
		}
		if _, err := tx.Exec(
			`INSERT INTO meal_plan_items (plan_id, day_of_week, meal_type, dish_id, servings, position) VALUES (?, ?, ?, ?, ?, ?)`,
			planID, it.DayOfWeek, it.MealType, it.DishID, servings, pos,
		); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// ConfirmPlan marks a meal plan inside spaceID as confirmed.
func (s *Store) ConfirmPlan(spaceID, planID int64) error {
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`UPDATE meal_plans SET status = ?, confirmed_at = ?, updated_at = ? WHERE id = ? AND space_id = ?`,
		model.PlanConfirmed, now, now, planID, spaceID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ReopenPlan moves a confirmed meal plan back to draft status for further editing.
func (s *Store) ReopenPlan(spaceID, planID int64) error {
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`UPDATE meal_plans SET status = ?, confirmed_at = NULL, updated_at = ? WHERE id = ? AND space_id = ?`,
		model.PlanDraft, now, planID, spaceID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeletePlan deletes a meal plan inside spaceID and cascaded items/checks.
func (s *Store) DeletePlan(spaceID, planID int64) error {
	res, err := s.db.Exec(`DELETE FROM meal_plans WHERE id = ? AND space_id = ?`, planID, spaceID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// SetGroceryCheck stores whether an aggregated shopping item has been bought.
func (s *Store) SetGroceryCheck(spaceID, planID int64, itemKey string, checked bool) error {
	var exists int
	if err := s.db.QueryRow(`SELECT 1 FROM meal_plans WHERE id = ? AND space_id = ?`, planID, spaceID).Scan(&exists); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	chk := 0
	if checked {
		chk = 1
	}
	_, err := s.db.Exec(
		`INSERT INTO plan_grocery_checks (plan_id, item_key, checked) VALUES (?, ?, ?)
		 ON CONFLICT(plan_id, item_key) DO UPDATE SET checked = excluded.checked`,
		planID, itemKey, chk,
	)
	return err
}

func (s *Store) loadPlanItems(planID int64) ([]model.PlanItem, error) {
	rows, err := s.db.Query(
		`SELECT mpi.id, mpi.plan_id, mpi.day_of_week, mpi.meal_type, mpi.dish_id, d.name, d.category, d.source, d.shop, mpi.servings, mpi.position
		 FROM meal_plan_items mpi
		 JOIN dishes d ON d.id = mpi.dish_id
		 WHERE mpi.plan_id = ?
		 ORDER BY mpi.day_of_week ASC,
		   CASE mpi.meal_type
		     WHEN 'breakfast' THEN 1
		     WHEN 'lunch' THEN 2
		     WHEN 'dinner' THEN 3
		     WHEN 'snack' THEN 4
		     ELSE 5
		   END ASC,
		   mpi.position ASC, mpi.id ASC`,
		planID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.PlanItem, 0)
	dishIDs := make(map[int64]bool)
	for rows.Next() {
		var it model.PlanItem
		if err := rows.Scan(&it.ID, &it.PlanID, &it.DayOfWeek, &it.MealType, &it.DishID, &it.DishName, &it.Category, &it.Source, &it.Shop, &it.Servings, &it.Position); err != nil {
			return nil, err
		}
		items = append(items, it)
		dishIDs[it.DishID] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return items, nil
	}

	ingByDish := make(map[int64][]model.DishIngredient, len(dishIDs))
	ingRows, err := s.db.Query(
		`SELECT di.id, di.dish_id, di.name, di.kind, di.quantity, di.unit, di.note
		 FROM dish_ingredients di
		 WHERE di.dish_id IN (SELECT DISTINCT dish_id FROM meal_plan_items WHERE plan_id = ?)
		 ORDER BY di.id ASC`,
		planID,
	)
	if err != nil {
		return nil, err
	}
	defer ingRows.Close()

	for ingRows.Next() {
		var ing model.DishIngredient
		if err := ingRows.Scan(&ing.ID, &ing.DishID, &ing.Name, &ing.Kind, &ing.Quantity, &ing.Unit, &ing.Note); err != nil {
			return nil, err
		}
		ingByDish[ing.DishID] = append(ingByDish[ing.DishID], ing)
	}
	if err := ingRows.Err(); err != nil {
		return nil, err
	}

	for i := range items {
		items[i].Ingredients = ingByDish[items[i].DishID]
	}
	return items, nil
}

func (s *Store) loadGroceryChecks(planID int64) (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT item_key, checked FROM plan_grocery_checks WHERE plan_id = ?`, planID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	checks := make(map[string]bool)
	for rows.Next() {
		var k string
		var c int
		if err := rows.Scan(&k, &c); err != nil {
			return nil, err
		}
		if c != 0 {
			checks[k] = true
		}
	}
	return checks, rows.Err()
}
