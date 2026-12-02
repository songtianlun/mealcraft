package service

import (
	"math/rand"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

func TestGeneratePlanItems_RespectsSlotsAndVariety(t *testing.T) {
	dishes := []model.Dish{
		{ID: 1, Name: "西红柿炒鸡蛋", Category: "半荤半素", MealTypes: []string{model.MealLunch, model.MealDinner}},
		{ID: 2, Name: "宫保鸡丁", Category: "荤菜", MealTypes: []string{model.MealLunch, model.MealDinner}},
		{ID: 3, Name: "蒜蓉西兰花", Category: "素菜", MealTypes: []string{model.MealLunch, model.MealDinner}},
		{ID: 4, Name: "红烧排骨", Category: "荤菜", MealTypes: []string{model.MealLunch, model.MealDinner}},
		{ID: 5, Name: "紫菜蛋花汤", Category: "汤羹", MealTypes: []string{model.MealLunch, model.MealDinner}},
		{ID: 6, Name: "牛奶燕麦", Category: "早餐", MealTypes: []string{model.MealBreakfast}},
	}

	// Monday-Friday dinner (2 dishes each) + Saturday-Sunday lunch (2 dishes each)
	slots := []model.SlotConfig{
		{DayOfWeek: 1, MealType: model.MealDinner, DishCount: 2},
		{DayOfWeek: 2, MealType: model.MealDinner, DishCount: 2},
		{DayOfWeek: 3, MealType: model.MealDinner, DishCount: 2},
		{DayOfWeek: 4, MealType: model.MealDinner, DishCount: 2},
		{DayOfWeek: 5, MealType: model.MealDinner, DishCount: 2},
		{DayOfWeek: 6, MealType: model.MealLunch, DishCount: 2},
		{DayOfWeek: 7, MealType: model.MealLunch, DishCount: 2},
	}

	items := GeneratePlanItems(dishes, slots, rand.New(rand.NewSource(42)))
	if len(items) != 14 {
		t.Fatalf("expected 14 items, got %d", len(items))
	}

	// No duplicate dish within the same meal slot, and breakfast-only dish should not be picked for lunch/dinner.
	slotSeen := make(map[string]map[int64]bool)
	for _, it := range items {
		if it.DishID == 6 {
			t.Errorf("unexpected breakfast-only dish %d in %s", it.DishID, it.MealType)
		}
		key := string(rune('0'+it.DayOfWeek)) + ":" + it.MealType
		if slotSeen[key] == nil {
			slotSeen[key] = make(map[int64]bool)
		}
		if slotSeen[key][it.DishID] {
			t.Errorf("duplicate dish %d inside slot %s", it.DishID, key)
		}
		slotSeen[key][it.DishID] = true
	}
}

func TestAggregateGroceries_NormalizesAndMergesUnits(t *testing.T) {
	items := []model.PlanItem{
		{
			DayOfWeek: 1,
			MealType:  model.MealDinner,
			DishName:  "西红柿炒鸡蛋",
			Servings:  1,
			Ingredients: []model.DishIngredient{
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 3, Unit: "个"},
				{Name: "番茄", Kind: model.KindIngredient, Quantity: 400, Unit: "g"},
				{Name: "盐", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 20, Unit: "ml"},
			},
		},
		{
			DayOfWeek: 2,
			MealType:  model.MealDinner,
			DishName:  "番茄牛腩",
			Servings:  2,
			Ingredients: []model.DishIngredient{
				{Name: "番茄", Kind: model.KindIngredient, Quantity: 0.4, Unit: "kg"}, // 400g * 2 = 800g -> total 1200g = 1.2 kg
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 1, Unit: "个"},    // 1 * 2 = 2 -> total 5 个
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 0.5, Unit: "L"},  // 500ml * 2 = 1000ml -> total 1020ml = 1.02 L
			},
		},
	}

	checks := map[string]bool{"ingredient:鸡蛋": true}
	groceries := AggregateGroceries(items, checks)

	if len(groceries) != 4 {
		t.Fatalf("expected 4 aggregated grocery items, got %d", len(groceries))
	}

	// Ingredients must come before seasonings.
	if groceries[0].Kind != model.KindIngredient || groceries[1].Kind != model.KindIngredient {
		t.Fatalf("expected ingredients first, got %s, %s", groceries[0].Kind, groceries[1].Kind)
	}
	if groceries[2].Kind != model.KindSeasoning || groceries[3].Kind != model.KindSeasoning {
		t.Fatalf("expected seasonings after ingredients, got %s, %s", groceries[2].Kind, groceries[3].Kind)
	}

	byKey := make(map[string]model.GroceryItem)
	for _, g := range groceries {
		byKey[g.Key] = g
	}

	egg := byKey["ingredient:鸡蛋"]
	if !egg.Checked || len(egg.Totals) != 1 || egg.Totals[0].Quantity != 5 || egg.Totals[0].Unit != "个" {
		t.Errorf("unexpected egg total: %+v", egg)
	}

	tomato := byKey["ingredient:番茄"]
	if len(tomato.Totals) != 1 || tomato.Totals[0].Quantity != 1.2 || tomato.Totals[0].Unit != "kg" {
		t.Errorf("expected 1.2 kg tomato, got %+v", tomato.Totals)
	}

	oil := byKey["seasoning:食用油"]
	if len(oil.Totals) != 1 || oil.Totals[0].Quantity != 1.02 || oil.Totals[0].Unit != "L" {
		t.Errorf("expected 1.02 L oil, got %+v", oil.Totals)
	}
}

func TestAggregateGroceries_MergesSameNameAcrossKinds(t *testing.T) {
	items := []model.PlanItem{
		{
			DayOfWeek: 1,
			MealType:  model.MealDinner,
			DishName:  "葱烧豆腐",
			Servings:  1,
			Ingredients: []model.DishIngredient{
				{Name: "葱", Kind: model.KindIngredient, Quantity: 10, Unit: "g"},
			},
		},
		{
			DayOfWeek: 2,
			MealType:  model.MealDinner,
			DishName:  "清蒸鲈鱼",
			Servings:  1,
			Ingredients: []model.DishIngredient{
				{Name: "葱", Kind: model.KindSeasoning, Quantity: 15, Unit: "g"},
			},
		},
	}

	groceries := AggregateGroceries(items, nil)
	if len(groceries) != 1 {
		t.Fatalf("expected 1 merged grocery item for 葱, got %+v", groceries)
	}
	if groceries[0].Name != "葱" || groceries[0].Kind != model.KindIngredient {
		t.Fatalf("expected merged 葱 as ingredient, got %+v", groceries[0])
	}
	if len(groceries[0].Totals) != 1 || groceries[0].Totals[0].Quantity != 25 || groceries[0].Totals[0].Unit != "g" {
		t.Fatalf("expected 25 g total, got %+v", groceries[0].Totals)
	}
}
