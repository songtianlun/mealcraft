package handler_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

func TestTakeoutDishes(t *testing.T) {
	srv := newTestServer(t)
	token := registerUser(t, srv, "alice", "Alice", "")

	decode := func(rec *httptest.ResponseRecorder, want int, out any) {
		t.Helper()
		if rec.Code != want {
			t.Fatalf("expected %d, got %d %s", want, rec.Code, rec.Body.String())
		}
		if err := json.NewDecoder(rec.Body).Decode(out); err != nil {
			t.Fatal(err)
		}
	}
	type dishResp struct {
		Dish model.Dish `json:"dish"`
	}
	type planResp struct {
		Plan model.MealPlan `json:"plan"`
	}
	rice := []map[string]any{{"name": "大米", "kind": "ingredient", "quantity": 100, "unit": "g"}}

	var takeout dishResp
	decode(doJSON(t, srv, "POST", "/api/dishes", token, map[string]any{
		"name": "黄焖鸡", "category": "荤菜", "source": "takeout", "shop": " 老店 ", "ingredients": rice,
	}), http.StatusCreated, &takeout)
	if d := takeout.Dish; d.Source != model.DishSourceTakeout || d.Shop != "老店" || len(d.Ingredients) != 0 {
		t.Fatalf("unexpected takeout dish: %+v", d)
	}
	path := "/api/dishes/" + strconv.FormatInt(takeout.Dish.ID, 10)

	// An update that doesn't mention the source keeps it.
	decode(doJSON(t, srv, "PUT", path, token, map[string]any{"name": "黄焖鸡米饭"}), http.StatusOK, &takeout)
	if d := takeout.Dish; d.Source != model.DishSourceTakeout || d.Shop != "老店" {
		t.Fatalf("source lost on legacy update: %+v", d)
	}
	if rec := doJSON(t, srv, "POST", "/api/dishes", token, map[string]any{"name": "x", "source": "bogus"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for bogus source, got %d", rec.Code)
	}

	// Takeout alone can't fill an automatic plan.
	slots := map[string]any{"slots": []map[string]any{{"day_of_week": 1, "meal_type": "dinner", "dish_count": 2}}}
	if rec := doJSON(t, srv, "POST", "/api/plans", token, slots); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 with only takeout dishes, got %d", rec.Code)
	}

	var home dishResp
	decode(doJSON(t, srv, "POST", "/api/dishes", token, map[string]any{
		"name": "米饭", "shop": "ignored", "ingredients": rice,
	}), http.StatusCreated, &home)
	if d := home.Dish; d.Source != model.DishSourceHomemade || d.Shop != "" || len(d.Ingredients) != 1 {
		t.Fatalf("unexpected default dish: %+v", d)
	}

	var plan planResp
	decode(doJSON(t, srv, "POST", "/api/plans", token, slots), http.StatusCreated, &plan)
	planPath := "/api/plans/" + strconv.FormatInt(plan.Plan.ID, 10)
	for _, it := range plan.Plan.Items {
		if it.DishID != home.Dish.ID {
			t.Fatalf("takeout was auto-planned: %+v", it)
		}
	}

	// Takeout can be placed by hand and adds nothing to the grocery list.
	var updated planResp
	decode(doJSON(t, srv, "PUT", planPath, token, map[string]any{"items": []map[string]any{
		{"day_of_week": 1, "meal_type": "dinner", "dish_id": takeout.Dish.ID, "servings": 1},
	}}), http.StatusOK, &updated)
	if p := updated.Plan; len(p.Items) != 1 || p.Items[0].Source != model.DishSourceTakeout || p.Items[0].Shop != "老店" || len(p.Groceries) != 0 {
		t.Fatalf("unexpected plan with takeout: %+v", p)
	}

	var regen planResp
	decode(doJSON(t, srv, "POST", planPath+"/regenerate", token, map[string]any{"day_of_week": 1, "meal_type": "dinner"}), http.StatusOK, &regen)
	if p := regen.Plan; len(p.Items) != 1 || p.Items[0].DishID != home.Dish.ID {
		t.Fatalf("unexpected regenerated plan: %+v", p)
	}
}
