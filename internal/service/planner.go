package service

import (
	"math/rand"
	"slices"
	"sort"

	"github.com/songtianlun/mealcraft/internal/model"
)

var mealOrder = map[string]int{
	model.MealBreakfast: 1,
	model.MealLunch:     2,
	model.MealDinner:    3,
	model.MealSnack:     4,
}

// NormalizeSlots cleans, deduplicates, and sorts day×meal slot definitions.
func NormalizeSlots(raw []model.SlotConfig) []model.SlotConfig {
	seen := make(map[string]int)
	out := make([]model.SlotConfig, 0, len(raw))
	for _, s := range raw {
		if s.DayOfWeek < 1 || s.DayOfWeek > 7 {
			continue
		}
		if _, ok := mealOrder[s.MealType]; !ok {
			continue
		}
		cnt := s.DishCount
		if cnt < 1 {
			cnt = 1
		}
		if cnt > 6 {
			cnt = 6
		}
		key := string(rune('0'+s.DayOfWeek)) + ":" + s.MealType
		if idx, exists := seen[key]; exists {
			out[idx].DishCount = cnt
			continue
		}
		seen[key] = len(out)
		out = append(out, model.SlotConfig{
			DayOfWeek: s.DayOfWeek,
			MealType:  s.MealType,
			DishCount: cnt,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DayOfWeek != out[j].DayOfWeek {
			return out[i].DayOfWeek < out[j].DayOfWeek
		}
		return mealOrder[out[i].MealType] < mealOrder[out[j].MealType]
	})
	return out
}

// HomemadeDishes drops takeout dishes. Automatic planning only suggests meals to cook;
// takeout is added to a plan by hand.
func HomemadeDishes(dishes []model.Dish) []model.Dish {
	out := make([]model.Dish, 0, len(dishes))
	for _, d := range dishes {
		if d.Source != model.DishSourceTakeout {
			out = append(out, d)
		}
	}
	return out
}

// GeneratePlanItems automatically fills each requested day×meal slot with dishes from the user's catalog.
// It prefers dishes tagged for that meal type, minimizes repeats across the week, and balances categories within a meal.
func GeneratePlanItems(dishes []model.Dish, slots []model.SlotConfig, rng *rand.Rand) []model.PlanItem {
	if len(dishes) == 0 || len(slots) == 0 {
		return []model.PlanItem{}
	}
	if rng == nil {
		rng = rand.New(rand.NewSource(rand.Int63()))
	}

	orderedSlots := NormalizeSlots(slots)
	usageCount := make(map[int64]int, len(dishes))
	usedByDay := make(map[int]map[int64]bool)

	items := make([]model.PlanItem, 0, len(orderedSlots)*2)

	for _, slot := range orderedSlots {
		if usedByDay[slot.DayOfWeek] == nil {
			usedByDay[slot.DayOfWeek] = make(map[int64]bool)
		}

		// Filter dishes suitable for this meal type first; fall back to full catalog if needed.
		preferred := make([]model.Dish, 0, len(dishes))
		for _, d := range dishes {
			if slices.Contains(d.MealTypes, slot.MealType) {
				preferred = append(preferred, d)
			}
		}

		usedInSlot := make(map[int64]bool)
		usedCategories := make(map[string]bool)

		for pos := 0; pos < slot.DishCount; pos++ {
			pool := preferred
			if len(pool) == 0 {
				pool = dishes
			}
			chosen := pickBestDish(pool, dishes, usageCount, usedByDay[slot.DayOfWeek], usedInSlot, usedCategories, rng)
			usageCount[chosen.ID]++
			usedByDay[slot.DayOfWeek][chosen.ID] = true
			usedInSlot[chosen.ID] = true
			usedCategories[chosen.Category] = true

			items = append(items, model.PlanItem{
				DayOfWeek: slot.DayOfWeek,
				MealType:  slot.MealType,
				DishID:    chosen.ID,
				DishName:  chosen.Name,
				Category:  chosen.Category,
				Source:    chosen.Source,
				Shop:      chosen.Shop,
				Servings:  1,
				Position:  pos,
			})
		}
	}

	return items
}

func pickBestDish(
	preferred []model.Dish,
	all []model.Dish,
	usageCount map[int64]int,
	usedToday map[int64]bool,
	usedInSlot map[int64]bool,
	usedCategories map[string]bool,
	rng *rand.Rand,
) model.Dish {
	// Score candidates: lower score is better.
	scorePool := func(pool []model.Dish) (model.Dish, int) {
		bestScore := 1 << 30
		var ties []model.Dish
		for _, d := range pool {
			score := usageCount[d.ID] * 10
			if usedInSlot[d.ID] {
				score += 1000
			}
			if usedToday[d.ID] {
				score += 100
			}
			if usedCategories[d.Category] {
				score += 5
			}
			if score < bestScore {
				bestScore = score
				ties = ties[:0]
				ties = append(ties, d)
			} else if score == bestScore {
				ties = append(ties, d)
			}
		}
		return ties[rng.Intn(len(ties))], bestScore
	}

	bestPref, prefScore := scorePool(preferred)
	// If preferred pool is forced to duplicate in the same slot, try full catalog for variety.
	if prefScore >= 1000 && len(all) > len(preferred) {
		bestAll, allScore := scorePool(all)
		if allScore < prefScore {
			return bestAll
		}
	}
	return bestPref
}
