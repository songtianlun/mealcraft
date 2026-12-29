package store

import (
	"sort"

	"github.com/songtianlun/mealcraft/internal/model"
)

// mealLogDishIDs expands a log's dish_ids into rows (j.value); malformed lists count as empty.
const mealLogDishIDs = `json_each(CASE WHEN json_valid(ml.dish_ids) THEN ml.dish_ids ELSE '[]' END) j`

// DishEatenStats returns, for every dish linked to a meal log in spaceID, how many meals it was
// part of and the last date it was eaten. Dishes never eaten are absent.
func (s *Store) DishEatenStats(spaceID int64) (map[int64]model.DishEaten, error) {
	rows, err := s.db.Query(
		`SELECT j.value, COUNT(DISTINCT ml.id), MAX(ml.log_date)
		 FROM meal_logs ml, `+mealLogDishIDs+`
		 WHERE ml.space_id = ? AND j.type = 'integer'
		 GROUP BY j.value`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[int64]model.DishEaten)
	for rows.Next() {
		var id int64
		var e model.DishEaten
		if err := rows.Scan(&id, &e.Count, &e.LastDate); err != nil {
			return nil, err
		}
		out[id] = e
	}
	return out, rows.Err()
}

// ListMealLogsByDish returns every meal log in spaceID that includes dishID, newest first.
func (s *Store) ListMealLogsByDish(spaceID, dishID int64) ([]model.MealLog, error) {
	rows, err := s.db.Query(
		mealLogSelect+`
		 WHERE ml.space_id = ?
		   AND EXISTS (SELECT 1 FROM `+mealLogDishIDs+` WHERE j.type = 'integer' AND j.value = ?)
		 ORDER BY ml.log_date DESC, ml.eaten_at DESC, ml.id DESC`,
		spaceID, dishID,
	)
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
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, s.attachDiners(out)
}

// MealStats aggregates the meal logs of spaceID within [from, to] (inclusive). An empty bound is
// open. A dinerID > 0 only counts meals that person ate; logs without diners belong to their author.
func (s *Store) MealStats(spaceID int64, from, to string, dinerID int64) (model.MealStats, error) {
	stats := model.MealStats{
		Daily:  []model.DayStat{},
		Meals:  []model.MealTypeStat{},
		Dishes: []model.DishStat{},
		Shops:  []model.ShopStat{},
	}
	library, err := s.ListDishes(spaceID)
	if err != nil {
		return stats, err
	}
	dishByID := make(map[int64]model.Dish, len(library))
	for _, d := range library {
		dishByID[d.ID] = d
	}

	rows, err := s.db.Query(
		`SELECT log_date, meal_type, user_id, dish_ids, diner_ids, images
		 FROM meal_logs
		 WHERE space_id = ? AND (? = '' OR log_date >= ?) AND (? = '' OR log_date <= ?)
		 ORDER BY log_date ASC`,
		spaceID, from, from, to, to,
	)
	if err != nil {
		return stats, err
	}
	defer rows.Close()

	mealIndex := make(map[string]int)
	for i, m := range []string{model.MealBreakfast, model.MealLunch, model.MealDinner, model.MealSnack} {
		stats.Meals = append(stats.Meals, model.MealTypeStat{MealType: m})
		mealIndex[m] = i
	}
	dishStats := make(map[int64]*model.DishStat)
	shopStats := make(map[string]*model.ShopStat)

	for rows.Next() {
		var date, mealType, dishJSON, dinerJSON, imagesJSON string
		var userID int64
		if err := rows.Scan(&date, &mealType, &userID, &dishJSON, &dinerJSON, &imagesJSON); err != nil {
			return stats, err
		}
		if dinerID > 0 && !ateMeal(parseInt64List(dinerJSON), userID, dinerID) {
			continue
		}

		// Links to dishes deleted from the library are ignored, so the meal may end up unlinked.
		linked, takeout := false, false
		seenDish := make(map[int64]bool)
		seenShop := make(map[string]bool)
		for _, id := range parseInt64List(dishJSON) {
			d, ok := dishByID[id]
			if !ok || seenDish[id] {
				continue
			}
			seenDish[id] = true
			linked = true
			ds := dishStats[id]
			if ds == nil {
				ds = &model.DishStat{
					DishID: id, Name: d.Name, Category: d.Category, Source: d.Source, Shop: d.Shop, ImageURL: d.ImageURL,
				}
				dishStats[id] = ds
			}
			ds.Count++
			ds.LastDate = date
			if d.Source != model.DishSourceTakeout {
				continue
			}
			takeout = true
			if !seenShop[d.Shop] {
				seenShop[d.Shop] = true
				ss := shopStats[d.Shop]
				if ss == nil {
					ss = &model.ShopStat{Shop: d.Shop}
					shopStats[d.Shop] = ss
				}
				ss.Count++
				ss.LastDate = date
			}
		}

		if n := len(stats.Daily); n == 0 || stats.Daily[n-1].Date != date {
			stats.Daily = append(stats.Daily, model.DayStat{Date: date})
		}
		day := &stats.Daily[len(stats.Daily)-1]
		stats.Logs++
		stats.Photos += len(parseStringList(imagesJSON))
		mi, known := mealIndex[mealType]
		if known {
			stats.Meals[mi].Count++
		}
		switch {
		case takeout:
			stats.Takeout++
			day.Takeout++
			if known {
				stats.Meals[mi].Takeout++
			}
		case linked:
			stats.Homemade++
			day.Homemade++
		default:
			stats.Unlinked++
			day.Unlinked++
		}
	}
	if err := rows.Err(); err != nil {
		return stats, err
	}

	for _, d := range dishStats {
		stats.Dishes = append(stats.Dishes, *d)
	}
	sort.Slice(stats.Dishes, func(i, j int) bool {
		a, b := stats.Dishes[i], stats.Dishes[j]
		if a.Count != b.Count {
			return a.Count > b.Count
		}
		if a.LastDate != b.LastDate {
			return a.LastDate > b.LastDate
		}
		return a.DishID < b.DishID
	})
	for _, sh := range shopStats {
		stats.Shops = append(stats.Shops, *sh)
	}
	sort.Slice(stats.Shops, func(i, j int) bool {
		a, b := stats.Shops[i], stats.Shops[j]
		if a.Count != b.Count {
			return a.Count > b.Count
		}
		if a.LastDate != b.LastDate {
			return a.LastDate > b.LastDate
		}
		return a.Shop < b.Shop
	})
	return stats, nil
}

func ateMeal(diners []int64, authorID, dinerID int64) bool {
	if len(diners) == 0 {
		return authorID == dinerID
	}
	for _, id := range diners {
		if id == dinerID {
			return true
		}
	}
	return false
}
