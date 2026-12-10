package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// mealLogSelect selects every meal log column plus the author's and last editor's display names.
// Columns must match the Scan order in scanMealLogRow.
const mealLogSelect = `SELECT ml.id, ml.space_id, ml.user_id,
        COALESCE(NULLIF(u.display_name, ''), u.username, '') AS author_name,
        ml.updated_by,
        COALESCE(NULLIF(ub.display_name, ''), ub.username, '') AS updater_name,
        ml.log_date, ml.meal_type, ml.title, ml.dish_ids, ml.notes, ml.images, ml.eaten_at,
        ml.created_at, ml.updated_at
 FROM meal_logs ml
 LEFT JOIN users u ON u.id = ml.user_id
 LEFT JOIN users ub ON ub.id = ml.updated_by`

// ListMealLogs returns daily meal logs for spaceID within [fromDate, toDate] (inclusive).
// When both are empty, returns the most recent 60 logs.
func (s *Store) ListMealLogs(spaceID int64, fromDate, toDate string) ([]model.MealLog, error) {
	var (
		rows *sql.Rows
		err  error
	)
	fromDate = strings.TrimSpace(fromDate)
	toDate = strings.TrimSpace(toDate)

	if fromDate != "" && toDate != "" {
		rows, err = s.db.Query(
			mealLogSelect+`
			 WHERE ml.space_id = ? AND ml.log_date >= ? AND ml.log_date <= ?
			 ORDER BY ml.log_date DESC,
			          CASE ml.meal_type
			            WHEN 'breakfast' THEN 1
			            WHEN 'lunch' THEN 2
			            WHEN 'dinner' THEN 3
			            WHEN 'snack' THEN 4
			            ELSE 5
			          END ASC,
			          ml.eaten_at ASC,
			          ml.id ASC`,
			spaceID, fromDate, toDate,
		)
	} else if fromDate != "" {
		rows, err = s.db.Query(
			mealLogSelect+`
			 WHERE ml.space_id = ? AND ml.log_date = ?
			 ORDER BY CASE ml.meal_type
			            WHEN 'breakfast' THEN 1
			            WHEN 'lunch' THEN 2
			            WHEN 'dinner' THEN 3
			            WHEN 'snack' THEN 4
			            ELSE 5
			          END ASC,
			          ml.eaten_at ASC,
			          ml.id ASC`,
			spaceID, fromDate,
		)
	} else {
		rows, err = s.db.Query(
			mealLogSelect+`
			 WHERE ml.space_id = ?
			 ORDER BY ml.log_date DESC, ml.id DESC
			 LIMIT 60`,
			spaceID,
		)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.MealLog, 0)
	for rows.Next() {
		item, err := scanMealLogRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// CountMealLogsByDate returns a map of YYYY-MM-DD -> log count for spaceID within [fromDate, toDate].
func (s *Store) CountMealLogsByDate(spaceID int64, fromDate, toDate string) (map[string]int, error) {
	rows, err := s.db.Query(
		`SELECT log_date, COUNT(*) FROM meal_logs
		 WHERE space_id = ? AND log_date >= ? AND log_date <= ?
		 GROUP BY log_date`,
		spaceID, strings.TrimSpace(fromDate), strings.TrimSpace(toDate),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	counts := make(map[string]int)
	for rows.Next() {
		var d string
		var c int
		if err := rows.Scan(&d, &c); err != nil {
			return nil, err
		}
		counts[d] = c
	}
	return counts, rows.Err()
}

// EarliestMealLogDate returns the oldest log_date recorded in spaceID, or "" when there are none.
func (s *Store) EarliestMealLogDate(spaceID int64) (string, error) {
	var d sql.NullString
	if err := s.db.QueryRow(`SELECT MIN(log_date) FROM meal_logs WHERE space_id = ?`, spaceID).Scan(&d); err != nil {
		return "", err
	}
	return d.String, nil
}

// CreateMealLog inserts a daily dining record into spaceID.
func (s *Store) CreateMealLog(userID, spaceID int64, input model.MealLog) (model.MealLog, error) {
	item := normalizeMealLog(input)
	item.UserID = userID
	item.SpaceID = spaceID
	now := time.Now().UTC()
	item.CreatedAt = now
	item.UpdatedAt = now

	dishIDsJSON, _ := json.Marshal(item.DishIDs)
	imagesJSON, _ := json.Marshal(item.Images)

	res, err := s.db.Exec(
		`INSERT INTO meal_logs (space_id, user_id, updated_by, log_date, meal_type, title, dish_ids, notes, images, eaten_at, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		item.SpaceID, item.UserID, item.UserID, item.LogDate, item.MealType, item.Title,
		string(dishIDsJSON), item.Notes, string(imagesJSON), item.EatenAt,
		item.CreatedAt, item.UpdatedAt,
	)
	if err != nil {
		return model.MealLog{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.MealLog{}, err
	}
	return s.GetMealLog(spaceID, id)
}

// GetMealLog loads one meal log entry scoped to spaceID.
func (s *Store) GetMealLog(spaceID, id int64) (model.MealLog, error) {
	row := s.db.QueryRow(
		mealLogSelect+`
		 WHERE ml.id = ? AND ml.space_id = ?`,
		id, spaceID,
	)
	item, err := scanMealLogRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return model.MealLog{}, ErrNotFound
		}
		return model.MealLog{}, err
	}
	return item, nil
}

// UpdateMealLog updates an existing meal log inside spaceID, recording editorID as the last editor.
func (s *Store) UpdateMealLog(editorID, spaceID, id int64, input model.MealLog) (model.MealLog, error) {
	item := normalizeMealLog(input)
	now := time.Now().UTC()

	dishIDsJSON, _ := json.Marshal(item.DishIDs)
	imagesJSON, _ := json.Marshal(item.Images)

	res, err := s.db.Exec(
		`UPDATE meal_logs
		 SET log_date = ?, meal_type = ?, title = ?, dish_ids = ?, notes = ?, images = ?, eaten_at = ?, updated_at = ?, updated_by = ?
		 WHERE id = ? AND space_id = ?`,
		item.LogDate, item.MealType, item.Title, string(dishIDsJSON),
		item.Notes, string(imagesJSON), item.EatenAt, now, editorID, id, spaceID,
	)
	if err != nil {
		return model.MealLog{}, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return model.MealLog{}, ErrNotFound
	}
	return s.GetMealLog(spaceID, id)
}

// DeleteMealLog deletes a meal log inside spaceID.
func (s *Store) DeleteMealLog(spaceID, id int64) error {
	res, err := s.db.Exec(`DELETE FROM meal_logs WHERE id = ? AND space_id = ?`, id, spaceID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func scanMealLogRow(sc interface{ Scan(dest ...any) error }) (model.MealLog, error) {
	var item model.MealLog
	var dishIDsJSON, imagesJSON string
	if err := sc.Scan(
		&item.ID, &item.SpaceID, &item.UserID, &item.AuthorName,
		&item.UpdatedBy, &item.UpdaterName,
		&item.LogDate, &item.MealType, &item.Title, &dishIDsJSON,
		&item.Notes, &imagesJSON, &item.EatenAt, &item.CreatedAt, &item.UpdatedAt,
	); err != nil {
		return model.MealLog{}, err
	}
	item.DishIDs = parseInt64List(dishIDsJSON)
	item.Images = parseStringList(imagesJSON)
	return item, nil
}

func normalizeMealLog(in model.MealLog) model.MealLog {
	in.LogDate = strings.TrimSpace(in.LogDate)
	if in.LogDate == "" {
		in.LogDate = time.Now().Format("2006-01-02")
	}
	switch in.MealType {
	case model.MealBreakfast, model.MealLunch, model.MealDinner, model.MealSnack:
	default:
		in.MealType = model.MealLunch
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Notes = strings.TrimSpace(in.Notes)
	in.EatenAt = strings.TrimSpace(in.EatenAt)

	seenIDs := make(map[int64]bool)
	cleanIDs := make([]int64, 0, len(in.DishIDs))
	for _, id := range in.DishIDs {
		if id > 0 && !seenIDs[id] {
			seenIDs[id] = true
			cleanIDs = append(cleanIDs, id)
		}
	}
	in.DishIDs = cleanIDs

	seenImgs := make(map[string]bool)
	cleanImgs := make([]string, 0, len(in.Images))
	for _, img := range in.Images {
		u := strings.TrimSpace(img)
		if u != "" && !seenImgs[u] {
			seenImgs[u] = true
			cleanImgs = append(cleanImgs, u)
			if len(cleanImgs) >= 6 {
				break
			}
		}
	}
	in.Images = cleanImgs
	return in
}

func parseInt64List(raw string) []int64 {
	var out []int64
	if err := json.Unmarshal([]byte(raw), &out); err != nil || out == nil {
		return []int64{}
	}
	return out
}

func parseStringList(raw string) []string {
	var out []string
	if err := json.Unmarshal([]byte(raw), &out); err != nil || out == nil {
		return []string{}
	}
	return out
}
