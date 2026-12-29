package handler_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

func TestMealStatsAndDishHistory(t *testing.T) {
	srv := newTestServer(t)
	token := registerUser(t, srv, "alice", "Alice", "")

	call := func(method, path string, body any, want int, out any) {
		t.Helper()
		rec := doJSON(t, srv, method, path, token, body)
		if rec.Code != want {
			t.Fatalf("%s %s: expected %d, got %d %s", method, path, want, rec.Code, rec.Body.String())
		}
		if out != nil {
			if err := json.NewDecoder(rec.Body).Decode(out); err != nil {
				t.Fatal(err)
			}
		}
	}
	newDish := func(name, source, shop string) int64 {
		var out struct{ Dish model.Dish }
		call("POST", "/api/dishes", map[string]any{"name": name, "source": source, "shop": shop}, http.StatusCreated, &out)
		return out.Dish.ID
	}
	newLog := func(date, meal string, dishes ...int64) model.MealLog {
		var out struct{ Log model.MealLog }
		call("POST", "/api/meal-logs", map[string]any{
			"log_date": date, "meal_type": meal, "title": "一餐", "dish_ids": dishes, "images": []string{"https://cdn.example.com/a.jpg"},
		}, http.StatusCreated, &out)
		return out.Log
	}
	stats := func(query string) model.MealStats {
		var out struct{ Stats model.MealStats }
		call("GET", "/api/meal-logs/stats"+query, nil, http.StatusOK, &out)
		return out.Stats
	}

	egg := newDish("番茄炒蛋", "homemade", "")
	chicken := newDish("黄焖鸡", "takeout", "老店")
	rice := newDish("卤肉饭", "takeout", "老店")
	never := newDish("没吃过", "homemade", "")
	gone := newDish("会被删除", "homemade", "")

	newLog("2026-11-30", "dinner", egg)
	newLog("2026-12-01", "lunch", chicken, rice) // one takeout meal, one order from the shop
	mixed := newLog("2026-12-01", "dinner", egg, chicken)
	newLog("2026-12-02", "dinner", egg)
	newLog("2026-12-03", "breakfast")
	newLog("2026-12-04", "lunch", gone)
	call("DELETE", fmt.Sprintf("/api/dishes/%d", gone), nil, http.StatusOK, nil)

	got := stats("?from=2026-12-01&to=2026-12-04")
	if got.Logs != 5 || got.Takeout != 2 || got.Homemade != 1 || got.Unlinked != 2 || got.Photos != 5 {
		t.Fatalf("unexpected totals: %+v", got)
	}
	if len(got.Daily) != 4 || got.Daily[0] != (model.DayStat{Date: "2026-12-01", Takeout: 2}) {
		t.Fatalf("unexpected daily: %+v", got.Daily)
	}
	if len(got.Dishes) != 3 || got.Dishes[0].DishID != egg || got.Dishes[0].Count != 2 || got.Dishes[0].LastDate != "2026-12-02" {
		t.Fatalf("unexpected dishes: %+v", got.Dishes)
	}
	if len(got.Shops) != 1 || got.Shops[0] != (model.ShopStat{Shop: "老店", Count: 2, LastDate: "2026-12-01"}) {
		t.Fatalf("a meal with two dishes from one shop counts once: %+v", got.Shops)
	}
	if got.Meals[1] != (model.MealTypeStat{MealType: "lunch", Count: 2, Takeout: 1}) {
		t.Fatalf("unexpected meals: %+v", got.Meals)
	}
	if all := stats(""); all.Logs != 6 || all.Daily[0].Date != "2026-11-30" {
		t.Fatalf("open range should cover everything: %+v", all)
	}
	if n := stats(fmt.Sprintf("?diner=%d", mixed.UserID)).Logs; n != 6 {
		t.Fatalf("expected all meals for the diner, got %d", n)
	}
	if n := stats("?diner=9999").Logs; n != 0 {
		t.Fatalf("expected no meals for a stranger, got %d", n)
	}
	for _, q := range []string{"?from=2026-13-01", "?from=2026-12-02&to=2026-12-01", "?diner=x"} {
		call("GET", "/api/meal-logs/stats"+q, nil, http.StatusBadRequest, nil)
	}

	var library struct{ Eaten map[int64]model.DishEaten }
	call("GET", "/api/dishes", nil, http.StatusOK, &library)
	if library.Eaten[egg] != (model.DishEaten{Count: 3, LastDate: "2026-12-02"}) || library.Eaten[never].Count != 0 {
		t.Fatalf("unexpected eaten counts: %+v", library.Eaten)
	}
	var detail struct {
		Dish model.Dish
		Logs []model.MealLog
	}
	call("GET", fmt.Sprintf("/api/dishes/%d", chicken), nil, http.StatusOK, &detail)
	if detail.Dish.ID != chicken || len(detail.Logs) != 2 || detail.Logs[0].ID != mixed.ID {
		t.Fatalf("unexpected dish history: %+v", detail)
	}
}

// Statistics never leak across spaces.
func TestMealStatsSpaceScoped(t *testing.T) {
	srv := newTestServer(t)
	alice := registerUser(t, srv, "alice", "Alice", "")
	rec := doJSON(t, srv, "POST", "/api/meal-logs", alice, map[string]any{"log_date": "2026-12-01", "title": "面"})
	if rec.Code != http.StatusCreated {
		t.Fatal(rec.Body.String())
	}
	var spaces struct {
		Spaces         []model.Space `json:"spaces"`
		CurrentSpaceID int64         `json:"current_space_id"`
	}
	rec = doJSON(t, srv, "GET", "/api/spaces", alice, nil)
	if err := json.NewDecoder(rec.Body).Decode(&spaces); err != nil {
		t.Fatal(err)
	}
	for _, sp := range spaces.Spaces {
		want := 0
		if sp.ID == spaces.CurrentSpaceID {
			want = 1
		}
		var out struct{ Stats model.MealStats }
		rec := doJSON(t, srv, "GET", fmt.Sprintf("/api/meal-logs/stats?space_id=%d", sp.ID), alice, nil)
		if err := json.NewDecoder(rec.Body).Decode(&out); err != nil {
			t.Fatal(err)
		}
		if out.Stats.Logs != want {
			t.Fatalf("space %d: expected %d logs, got %d", sp.ID, want, out.Stats.Logs)
		}
	}
}
