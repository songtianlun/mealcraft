package handler_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

// TestMealLogAuthorAndEditor verifies that a meal log keeps its original author while
// recording the family member who last edited it, and that range listing returns both.
func TestMealLogAuthorAndEditor(t *testing.T) {
	srv := newTestServer(t)

	adminToken := registerUser(t, srv, "dad", "爸爸", "")
	inv := doJSON(t, srv, "POST", "/api/admin/invites", adminToken, map[string]any{"max_uses": 1, "expires_in_days": 7})
	var invResp struct {
		Invite model.InviteCode `json:"invite"`
	}
	_ = json.NewDecoder(inv.Body).Decode(&invResp)
	memberToken := registerUser(t, srv, "mom", "妈妈", invResp.Invite.Code)

	// Both work in the shared global family space.
	var spaces struct {
		Spaces []model.Space `json:"spaces"`
	}
	r := doJSON(t, srv, "GET", "/api/spaces", adminToken, nil)
	_ = json.NewDecoder(r.Body).Decode(&spaces)
	var globalID int64
	for _, sp := range spaces.Spaces {
		if sp.Kind == model.SpaceKindGlobal {
			globalID = sp.ID
		}
	}
	for _, tok := range []string{adminToken, memberToken} {
		if r := doJSON(t, srv, "PUT", "/api/spaces/current", tok, map[string]any{"space_id": globalID}); r.Code != http.StatusOK {
			t.Fatalf("switch space: %d %s", r.Code, r.Body.String())
		}
	}

	r = doJSON(t, srv, "POST", "/api/meal-logs", memberToken, map[string]any{
		"log_date": "2026-12-05", "meal_type": "dinner", "title": "番茄牛腩",
	})
	if r.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", r.Code, r.Body.String())
	}
	var created struct {
		Log model.MealLog `json:"log"`
	}
	_ = json.NewDecoder(r.Body).Decode(&created)
	if created.Log.AuthorName != "妈妈" || created.Log.UpdaterName != "妈妈" || created.Log.UpdatedBy != created.Log.UserID {
		t.Fatalf("new log should be authored and last edited by its creator: %+v", created.Log)
	}

	r = doJSON(t, srv, "PUT", "/api/meal-logs/"+strconv.FormatInt(created.Log.ID, 10), adminToken, map[string]any{
		"log_date": "2026-12-05", "meal_type": "dinner", "title": "番茄牛腩配米饭",
	})
	if r.Code != http.StatusOK {
		t.Fatalf("update: %d %s", r.Code, r.Body.String())
	}
	var updated struct {
		Log model.MealLog `json:"log"`
	}
	_ = json.NewDecoder(r.Body).Decode(&updated)
	if updated.Log.AuthorName != "妈妈" || updated.Log.UpdaterName != "爸爸" || updated.Log.UserID == updated.Log.UpdatedBy {
		t.Fatalf("expected author 妈妈 and editor 爸爸, got %+v", updated.Log)
	}

	r = doJSON(t, srv, "GET", "/api/meal-logs?from=2026-12-01&to=2026-12-31&with_earliest=1", memberToken, nil)
	var list struct {
		Logs     []model.MealLog `json:"logs"`
		Earliest string          `json:"earliest"`
	}
	_ = json.NewDecoder(r.Body).Decode(&list)
	if len(list.Logs) != 1 || list.Logs[0].UpdaterName != "爸爸" || list.Logs[0].AuthorName != "妈妈" {
		t.Fatalf("range listing should carry author and editor: %+v", list.Logs)
	}
	if list.Earliest != "2026-12-05" {
		t.Fatalf("expected earliest log date 2026-12-05, got %q", list.Earliest)
	}
}
