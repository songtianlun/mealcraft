package handler_test

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"

	_ "modernc.org/sqlite"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func TestIngredientsDynamicMigrationAutoCreateAndMerge(t *testing.T) {
	dir := t.TempDir()

	st, err := store.Open(dir)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")

	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "chef",
		"password": "password123",
	})
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	token := authResp.Token

	// 1. Create a dish with duplicate ingredient entries -> should auto-merge within the dish
	// and auto-create ingredients in the space catalog.
	rec = doJSON(t, srv, "POST", "/api/dishes", token, model.Dish{
		Name:      "葱爆猪肉",
		Category:  "荤菜",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "猪肉", Kind: model.KindIngredient, Quantity: 200, Unit: "g"},
			{Name: "猪肉", Kind: model.KindIngredient, Quantity: 150, Unit: "g"},
			{Name: "小葱", Kind: model.KindIngredient, Quantity: 2, Unit: "根"},
			{Name: "生抽", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish: %d %s", rec.Code, rec.Body.String())
	}
	var createdDish struct {
		Dish model.Dish `json:"dish"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createdDish)
	if len(createdDish.Dish.Ingredients) != 3 {
		t.Fatalf("expected 3 merged ingredients, got %+v", createdDish.Dish.Ingredients)
	}
	if createdDish.Dish.Ingredients[0].Name != "猪肉" || createdDish.Dish.Ingredients[0].Quantity != 350 {
		t.Fatalf("expected merged 猪肉 350g, got %+v", createdDish.Dish.Ingredients[0])
	}

	_ = st.Close()

	// 2. Simulate upgrading from a pre-ingredients DB by dropping the ingredients table.
	rawDB, err := sql.Open("sqlite", filepath.Join(dir, "mealcraft.db"))
	if err != nil {
		t.Fatalf("open raw db: %v", err)
	}
	if _, err := rawDB.Exec(`DROP TABLE ingredients`); err != nil {
		t.Fatalf("drop ingredients table: %v", err)
	}
	_ = rawDB.Close()

	// 3. Reopen store -> dynamic migration should backfill 猪肉, 小葱, 生抽 into ingredients.
	st2, err := store.Open(dir)
	if err != nil {
		t.Fatalf("reopen store: %v", err)
	}
	defer st2.Close()
	srv2 := handler.NewServer(st2, auth.NewManager(secret), false, "test")

	rec = doJSON(t, srv2, "GET", "/api/ingredients", token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list ingredients: %d %s", rec.Code, rec.Body.String())
	}
	var listResp struct {
		Ingredients []model.Ingredient `json:"ingredients"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&listResp)
	byName := make(map[string]model.Ingredient)
	for _, it := range listResp.Ingredients {
		byName[it.Name] = it
	}
	if pork, ok := byName["猪肉"]; !ok || pork.Unit != "g" || pork.Kind != model.KindIngredient || pork.UsageCount != 1 {
		t.Fatalf("expected migrated 猪肉 (g, ingredient, usage=1), got %+v", byName)
	}
	if soy, ok := byName["生抽"]; !ok || soy.Unit != "勺" || soy.Kind != model.KindSeasoning {
		t.Fatalf("expected migrated 生抽 (勺, seasoning), got %+v", byName)
	}

	// 4. Create new ingredient via POST /api/ingredients and test deduplication.
	rec = doJSON(t, srv2, "POST", "/api/ingredients", token, map[string]string{
		"name": "牛腩",
		"kind": "ingredient",
		"unit": "g",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create ingredient 牛腩: %d %s", rec.Code, rec.Body.String())
	}
	var createdIng struct {
		Ingredient model.Ingredient `json:"ingredient"`
		Created    bool             `json:"created"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createdIng)
	if !createdIng.Created || createdIng.Ingredient.Name != "牛腩" || createdIng.Ingredient.Unit != "g" {
		t.Fatalf("unexpected created ingredient: %+v", createdIng)
	}

	// Duplicate returns 200 and existing canonical item.
	rec = doJSON(t, srv2, "POST", "/api/ingredients", token, map[string]string{
		"name": "牛腩",
		"kind": "ingredient",
		"unit": "斤",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on duplicate ingredient, got %d", rec.Code)
	}

	// 5. Creating a dish omitting unit/kind for existing ingredient inherits canonical unit/kind.
	rec = doJSON(t, srv2, "POST", "/api/dishes", token, model.Dish{
		Name:      "番茄牛腩",
		Category:  "荤菜",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "牛腩", Quantity: 500},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish inheriting canonical ingredient: %d %s", rec.Code, rec.Body.String())
	}
	var dish2 struct {
		Dish model.Dish `json:"dish"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&dish2)
	if len(dish2.Dish.Ingredients) != 1 || dish2.Dish.Ingredients[0].Unit != "g" || dish2.Dish.Ingredients[0].Kind != model.KindIngredient {
		t.Fatalf("expected inherited unit=g, kind=ingredient, got %+v", dish2.Dish.Ingredients)
	}

	// 6. Delete catalog ingredient.
	rec = doJSON(t, srv2, "DELETE", "/api/ingredients/"+strconv.FormatInt(createdIng.Ingredient.ID, 10), token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete ingredient: %d %s", rec.Code, rec.Body.String())
	}
}
