package handler_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

// TestMealLogDishes covers splitting a log into new dishes, linking a later log to one of them,
// and that a failed request creates nothing.
func TestMealLogDishes(t *testing.T) {
	srv := newTestServer(t)
	token := registerUser(t, srv, "alice", "Alice", "")

	type resp struct {
		Log    model.MealLog `json:"log"`
		Dishes []model.Dish  `json:"dishes"`
	}
	call := func(method, path string, body any, want int) resp {
		t.Helper()
		rec := doJSON(t, srv, method, path, token, body)
		if rec.Code != want {
			t.Fatalf("%s %s: expected %d, got %d %s", method, path, want, rec.Code, rec.Body.String())
		}
		var out resp
		if err := json.NewDecoder(rec.Body).Decode(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	newLog := func(date, title string) string {
		l := call("POST", "/api/meal-logs", map[string]any{
			"log_date": date, "meal_type": "dinner", "title": title, "notes": "微辣",
			"images": []string{"https://cdn.example.com/a.jpg"},
		}, http.StatusCreated).Log
		return "/api/meal-logs/" + strconv.FormatInt(l.ID, 10) + "/dishes"
	}

	first := newLog("2026-12-01", "黄焖鸡、蒜泥茄子")
	split := call("PUT", first, map[string]any{"items": []map[string]any{
		{"dish": map[string]any{"name": "黄焖鸡", "source": "takeout", "shop": "老店", "image_url": "https://cdn.example.com/a.jpg", "notes": "微辣"}},
		{"dish": map[string]any{"name": "蒜泥茄子", "source": "homemade"}},
	}}, http.StatusOK)
	if len(split.Dishes) != 2 || len(split.Log.DishIDs) != 2 || split.Log.DishIDs[0] != split.Dishes[0].ID {
		t.Fatalf("log should link both new dishes in order: %+v", split)
	}
	if d := split.Dishes[0]; d.Source != model.DishSourceTakeout || d.Shop != "老店" || d.ImageURL == "" || d.Notes != "微辣" {
		t.Fatalf("dish content lost: %+v", d)
	}
	if l := split.Log; l.Title != "黄焖鸡、蒜泥茄子" || l.Notes != "微辣" || len(l.Images) != 1 {
		t.Fatalf("omitted title/notes and photos should be kept: %+v", l)
	}

	// Another day: link the existing dish, what was typed becomes the note.
	second := newLog("2026-12-02", "又点了鸡")
	linked := call("PUT", second, map[string]any{
		"items": []map[string]any{{"dish_id": split.Dishes[0].ID}, {"dish_id": split.Dishes[0].ID}},
		"title": "黄焖鸡", "notes": "又点了鸡\n微辣",
	}, http.StatusOK)
	if len(linked.Dishes) != 0 || len(linked.Log.DishIDs) != 1 || linked.Log.Title != "黄焖鸡" || linked.Log.Notes != "又点了鸡\n微辣" {
		t.Fatalf("unexpected linked log: %+v", linked)
	}

	// Invalid requests are rejected as a whole.
	call("PUT", second, map[string]any{"items": []map[string]any{
		{"dish": map[string]any{"name": "不该出现"}}, {"dish_id": 99999},
	}}, http.StatusBadRequest)
	call("PUT", second, map[string]any{"items": []map[string]any{{"dish": map[string]any{"name": " "}}}}, http.StatusBadRequest)
	call("PUT", second, map[string]any{}, http.StatusBadRequest)
	call("PUT", "/api/meal-logs/99999/dishes", map[string]any{"items": []map[string]any{}}, http.StatusNotFound)
	if got := call("GET", "/api/dishes", nil, http.StatusOK).Dishes; len(got) != 2 {
		t.Fatalf("failed requests must not create dishes, got %d", len(got))
	}
}
