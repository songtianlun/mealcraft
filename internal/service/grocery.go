package service

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
)

// AggregateGroceries sums all ingredients and seasonings across a meal plan's items,
// normalizing compatible units (g <-> kg, ml <-> L) and preserving dish source attribution.
func AggregateGroceries(items []model.PlanItem, checks map[string]bool) []model.GroceryItem {
	type bucket struct {
		key      string
		name     string
		kind     string
		unitSums map[string]float64
		sources  []model.GrocerySource
	}

	buckets := make(map[string]*bucket)

	for _, item := range items {
		mult := item.Servings
		if mult <= 0 {
			mult = 1
		}
		for _, ing := range item.Ingredients {
			name := strings.TrimSpace(ing.Name)
			if name == "" {
				continue
			}
			kind := ing.Kind
			if kind != model.KindSeasoning {
				kind = model.KindIngredient
			}
			// Merge by normalized ingredient name so the same ingredient never appears twice
			// even if legacy dishes tagged it under different kinds.
			lowerName := strings.ToLower(name)
			b, ok := buckets[lowerName]
			if !ok {
				b = &bucket{
					key:      kind + ":" + lowerName,
					name:     name,
					kind:     kind,
					unitSums: make(map[string]float64),
					sources:  make([]model.GrocerySource, 0),
				}
				buckets[lowerName] = b
			} else if b.kind != model.KindIngredient && kind == model.KindIngredient {
				// Prefer ingredient kind when a name appears as both ingredient and seasoning.
				b.kind = model.KindIngredient
				b.key = b.kind + ":" + lowerName
			}

			qty := round2(ing.Quantity * mult)
			normQty, normUnit := normalizeUnit(qty, ing.Unit)
			b.unitSums[normUnit] = round2(b.unitSums[normUnit] + normQty)
			b.sources = append(b.sources, model.GrocerySource{
				DishName:  item.DishName,
				DayOfWeek: item.DayOfWeek,
				MealType:  item.MealType,
				Quantity:  qty,
				Unit:      strings.TrimSpace(ing.Unit),
			})
		}
	}

	out := make([]model.GroceryItem, 0, len(buckets))
	for lowerName, b := range buckets {
		totals := make([]model.GroceryUnitTotal, 0, len(b.unitSums))
		for u, q := range b.unitSums {
			dispQty, dispUnit := formatDisplayUnit(q, u)
			totals = append(totals, model.GroceryUnitTotal{
				Quantity: dispQty,
				Unit:     dispUnit,
			})
		}
		sort.Slice(totals, func(i, j int) bool {
			return totals[i].Unit < totals[j].Unit
		})
		checked := checks[b.key] || checks[model.KindIngredient+":"+lowerName] || checks[model.KindSeasoning+":"+lowerName]
		out = append(out, model.GroceryItem{
			Key:     b.key,
			Name:    b.name,
			Kind:    b.kind,
			Totals:  totals,
			Checked: checked,
			Sources: b.sources,
		})
	}

	// Sort: ingredients first, then seasonings; alphabetically inside each kind.
	sort.Slice(out, func(i, j int) bool {
		if out[i].Kind != out[j].Kind {
			return out[i].Kind == model.KindIngredient
		}
		return out[i].Name < out[j].Name
	})

	return out
}

func normalizeUnit(qty float64, unit string) (float64, string) {
	u := strings.TrimSpace(unit)
	lower := strings.ToLower(u)
	switch lower {
	case "kg", "千克", "公斤":
		return qty * 1000, "g"
	case "斤":
		return qty * 500, "g"
	case "克", "g":
		return qty, "g"
	case "l", "升":
		return qty * 1000, "ml"
	case "毫升", "ml":
		return qty, "ml"
	case "":
		return qty, "适量"
	default:
		return qty, u
	}
}

func formatDisplayUnit(qty float64, unit string) (float64, string) {
	if unit == "g" && qty >= 1000 {
		return round2(qty / 1000), "kg"
	}
	if unit == "ml" && qty >= 1000 {
		return round2(qty / 1000), "L"
	}
	return round2(qty), unit
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

// FormatTotal renders a GroceryUnitTotal cleanly for text export.
func FormatTotal(t model.GroceryUnitTotal) string {
	if t.Quantity <= 0 {
		return t.Unit
	}
	if t.Quantity == math.Trunc(t.Quantity) {
		return fmt.Sprintf("%d %s", int64(t.Quantity), t.Unit)
	}
	return fmt.Sprintf("%g %s", t.Quantity, t.Unit)
}
