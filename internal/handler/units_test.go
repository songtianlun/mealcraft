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

func TestUnitsDynamicMigrationAndCRUD(t *testing.T) {
	dir := t.TempDir()

	// 1. Open store, register user, create a dish with legacy custom units.
	st, err := store.Open(dir)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")

	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "cook",
		"password": "password123",
	})
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	token := authResp.Token

	rec = doJSON(t, srv, "POST", "/api/dishes", token, model.Dish{
		Name:      "老干妈拌面",
		Category:  "主食",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "挂面", Kind: model.KindIngredient, Quantity: 1, Unit: "小捆"},
			{Name: "香醋", Kind: model.KindSeasoning, Quantity: 3, Unit: "滴"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish: %d %s", rec.Code, rec.Body.String())
	}
	_ = st.Close()

	// 2. Simulate upgrading from a pre-units DB by dropping the units table while keeping dishes & dish_ingredients!
	rawDB, err := sql.Open("sqlite", filepath.Join(dir, "mealcraft.db"))
	if err != nil {
		t.Fatalf("open raw db: %v", err)
	}
	if _, err := rawDB.Exec(`DROP TABLE units`); err != nil {
		t.Fatalf("drop units table: %v", err)
	}
	_ = rawDB.Close()

	// 3. Reopen store -> dynamic migration should recreate units table and backfill "小捆" and "滴"!
	st2, err := store.Open(dir)
	if err != nil {
		t.Fatalf("reopen store: %v", err)
	}
	defer st2.Close()
	srv2 := handler.NewServer(st2, auth.NewManager(secret), false, "test")

	rec = doJSON(t, srv2, "GET", "/api/units", token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list units: %d %s", rec.Code, rec.Body.String())
	}
	var unitsResp struct {
		Units []model.Unit `json:"units"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&unitsResp)

	has := make(map[string]model.Unit)
	for _, u := range unitsResp.Units {
		has[u.Name] = u
	}
	if _, ok := has["个"]; !ok {
		t.Fatalf("expected built-in unit 个 to exist")
	}
	if _, ok := has["小捆"]; !ok {
		t.Fatalf("expected dynamically migrated unit 小捆 to exist, got %+v", unitsResp.Units)
	}
	if _, ok := has["滴"]; !ok {
		t.Fatalf("expected dynamically migrated unit 滴 to exist, got %+v", unitsResp.Units)
	}

	// 4. Create a new custom unit via POST /api/units.
	rec = doJSON(t, srv2, "POST", "/api/units", token, map[string]string{"name": "罐"})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create unit 罐: %d %s", rec.Code, rec.Body.String())
	}
	var createdUnit struct {
		Unit    model.Unit `json:"unit"`
		Created bool       `json:"created"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createdUnit)
	if !createdUnit.Created || createdUnit.Unit.Name != "罐" {
		t.Fatalf("unexpected create response: %+v", createdUnit)
	}

	// Duplicate returns 200 without duplicating.
	rec = doJSON(t, srv2, "POST", "/api/units", token, map[string]string{"name": "罐"})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on existing unit, got %d", rec.Code)
	}

	// Built-in unit cannot be deleted.
	builtinID := has["个"].ID
	rec = doJSON(t, srv2, "DELETE", "/api/units/"+strconv.FormatInt(builtinID, 10), token, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 deleting builtin unit, got %d", rec.Code)
	}

	// Custom unit can be deleted.
	rec = doJSON(t, srv2, "DELETE", "/api/units/"+strconv.FormatInt(createdUnit.Unit.ID, 10), token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 deleting custom unit, got %d", rec.Code)
	}
}
