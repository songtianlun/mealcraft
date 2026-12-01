package handler_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"

	"github.com/songtianlun/mealcraft/internal/model"
)

func TestFamilySpacesLifecyclePermissionsAndMemory(t *testing.T) {
	srv := newTestServer(t)

	// 1. Register Alice (admin) and enable open registration for test users Bob & Charlie.
	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":     "alice",
		"display_name": "Alice",
		"password":     "password123",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("register alice: %d %s", rec.Code, rec.Body.String())
	}
	var aliceAuth struct {
		User  model.User `json:"user"`
		Token string     `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&aliceAuth)

	rec = doJSON(t, srv, "PUT", "/api/admin/settings", aliceAuth.Token, map[string]bool{
		"allow_registration":        true,
		"allow_invite_registration": true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("enable reg: %d", rec.Code)
	}

	// Register Bob & Charlie
	registerUser := func(username, display string) (model.User, string) {
		r := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
			"username":     username,
			"display_name": display,
			"password":     "password123",
		})
		if r.Code != http.StatusCreated {
			t.Fatalf("register %s: %d %s", username, r.Code, r.Body.String())
		}
		var out struct {
			User  model.User `json:"user"`
			Token string     `json:"token"`
		}
		_ = json.NewDecoder(r.Body).Decode(&out)
		return out.User, out.Token
	}
	bobUser, bobToken := registerUser("bob", "Bob")
	_, charlieToken := registerUser("charlie", "Charlie")

	// 2. Alice has both Global Family Space and Personal Default Space, and server remembers personal default initially.
	rec = doJSON(t, srv, "GET", "/api/spaces", aliceAuth.Token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list spaces: %d %s", rec.Code, rec.Body.String())
	}
	var aliceSpaces struct {
		Spaces         []model.Space `json:"spaces"`
		CurrentSpaceID int64         `json:"current_space_id"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&aliceSpaces)
	if len(aliceSpaces.Spaces) != 2 {
		t.Fatalf("expected 2 initial spaces (global + personal), got %d", len(aliceSpaces.Spaces))
	}

	var globalID, personalID int64
	for _, sp := range aliceSpaces.Spaces {
		if sp.Kind == model.SpaceKindGlobal {
			globalID = sp.ID
		} else if sp.Kind == model.SpaceKindPersonal {
			personalID = sp.ID
		}
	}
	if globalID == 0 || personalID == 0 {
		t.Fatalf("expected both global and personal spaces, got %+v", aliceSpaces.Spaces)
	}
	if aliceSpaces.CurrentSpaceID != personalID {
		t.Fatalf("expected initial current_space_id=%d, got %d", personalID, aliceSpaces.CurrentSpaceID)
	}

	// 3. Global and personal default spaces cannot be deleted.
	if rec = doJSON(t, srv, "DELETE", "/api/spaces/"+strconv.FormatInt(globalID, 10), aliceAuth.Token, nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 deleting global space, got %d", rec.Code)
	}
	if rec = doJSON(t, srv, "DELETE", "/api/spaces/"+strconv.FormatInt(personalID, 10), aliceAuth.Token, nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 deleting personal default space, got %d", rec.Code)
	}

	// 4. Switch Alice's current space to Global space and verify server remembers it.
	rec = doJSON(t, srv, "PUT", "/api/spaces/current", aliceAuth.Token, map[string]int64{"space_id": globalID})
	if rec.Code != http.StatusOK {
		t.Fatalf("switch to global: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, srv, "GET", "/api/spaces", aliceAuth.Token, nil)
	_ = json.NewDecoder(rec.Body).Decode(&aliceSpaces)
	if aliceSpaces.CurrentSpaceID != globalID {
		t.Fatalf("expected remembered current_space_id=%d, got %d", globalID, aliceSpaces.CurrentSpaceID)
	}

	// 5. Alice creates a custom space ("周末聚餐") and switches to it.
	rec = doJSON(t, srv, "POST", "/api/spaces", aliceAuth.Token, map[string]any{
		"name":        "周末聚餐",
		"description": "周末朋友来家吃饭",
		"switch":      true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create custom space: %d %s", rec.Code, rec.Body.String())
	}
	var createdSp struct {
		Space model.Space `json:"space"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&createdSp)
	customID := createdSp.Space.ID
	customIDStr := strconv.FormatInt(customID, 10)

	// Alice renames the custom space.
	rec = doJSON(t, srv, "PUT", "/api/spaces/"+customIDStr, aliceAuth.Token, map[string]string{
		"name":        "周末家庭聚餐",
		"description": "更新后的描述",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update custom space: %d %s", rec.Code, rec.Body.String())
	}

	// Alice adds a dish to the custom space (her current active space).
	rec = doJSON(t, srv, "POST", "/api/dishes", aliceAuth.Token, model.Dish{
		Name:      "红烧排骨",
		Category:  "荤菜",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "猪肋排", Kind: model.KindIngredient, Quantity: 500, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish in custom space: %d %s", rec.Code, rec.Body.String())
	}

	// 6. Alice invites Bob directly as VIEWER (旁观).
	rec = doJSON(t, srv, "POST", "/api/spaces/"+customIDStr+"/invitations", aliceAuth.Token, map[string]any{
		"type":     "user",
		"username": "bob",
		"role":     model.SpaceRoleViewer,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("invite bob: %d %s", rec.Code, rec.Body.String())
	}
	var invResp struct {
		Invitation model.SpaceInvitation `json:"invitation"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&invResp)

	// Bob sees pending invitation and accepts it.
	rec = doJSON(t, srv, "GET", "/api/spaces", bobToken, nil)
	var bobSpaces struct {
		Spaces             []model.Space           `json:"spaces"`
		CurrentSpaceID     int64                   `json:"current_space_id"`
		PendingInvitations []model.SpaceInvitation `json:"pending_invitations"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&bobSpaces)
	if len(bobSpaces.PendingInvitations) != 1 {
		t.Fatalf("expected 1 pending invite for bob, got %d", len(bobSpaces.PendingInvitations))
	}

	rec = doJSON(t, srv, "POST", "/api/spaces/invitations/"+strconv.FormatInt(invResp.Invitation.ID, 10)+"/accept", bobToken, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("bob accept invite: %d %s", rec.Code, rec.Body.String())
	}

	// Bob (as viewer) can READ dishes in custom space...
	rec = doJSON(t, srv, "GET", "/api/dishes", bobToken, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("bob read dishes: %d %s", rec.Code, rec.Body.String())
	}
	var dishesResp struct {
		Dishes []model.Dish `json:"dishes"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&dishesResp)
	if len(dishesResp.Dishes) != 1 || dishesResp.Dishes[0].Name != "红烧排骨" {
		t.Fatalf("expected bob to see 红烧排骨, got %+v", dishesResp.Dishes)
	}

	// ...but Bob (as viewer) CANNOT create dishes or plans in custom space (403 Forbidden)!
	rec = doJSON(t, srv, "POST", "/api/dishes", bobToken, model.Dish{Name: "清蒸鱼"})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for viewer creating dish, got %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, srv, "POST", "/api/plans", bobToken, map[string]any{
		"title": "旁观者尝试建菜单",
		"slots": []model.SlotConfig{{DayOfWeek: 6, MealType: model.MealDinner, DishCount: 1}},
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for viewer creating plan, got %d %s", rec.Code, rec.Body.String())
	}

	// 7. Alice promotes Bob from viewer -> editor (参与).
	rec = doJSON(t, srv, "PATCH", "/api/spaces/"+customIDStr+"/members/"+strconv.FormatInt(bobUser.ID, 10), aliceAuth.Token, map[string]string{
		"role": model.SpaceRoleEditor,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("promote bob to editor: %d %s", rec.Code, rec.Body.String())
	}

	// Now Bob CAN directly add dishes and create meal plans in the shared space!
	rec = doJSON(t, srv, "POST", "/api/dishes", bobToken, model.Dish{
		Name:      "蒜蓉西兰花",
		Category:  "素菜",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "西兰花", Kind: model.KindIngredient, Quantity: 300, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("editor bob create dish failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, srv, "POST", "/api/plans", bobToken, map[string]any{
		"title": "周末聚餐菜单",
		"slots": []model.SlotConfig{{DayOfWeek: 6, MealType: model.MealDinner, DishCount: 2}},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("editor bob create plan failed: %d %s", rec.Code, rec.Body.String())
	}

	// 8. Alice generates a shareable link invite code (role=editor, max_uses=1); Charlie joins via code.
	rec = doJSON(t, srv, "POST", "/api/spaces/"+customIDStr+"/invitations", aliceAuth.Token, map[string]any{
		"type":            "link",
		"role":            model.SpaceRoleEditor,
		"max_uses":        1,
		"expires_in_days": 7,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create link invite: %d %s", rec.Code, rec.Body.String())
	}
	var linkInv struct {
		Invitation model.SpaceInvitation `json:"invitation"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&linkInv)

	rec = doJSON(t, srv, "POST", "/api/spaces/join", charlieToken, map[string]string{
		"code": linkInv.Invitation.Code,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("charlie join by code: %d %s", rec.Code, rec.Body.String())
	}

	// 9. Alice deletes custom space; Bob's current_space_id automatically falls back to his personal default space!
	rec = doJSON(t, srv, "DELETE", "/api/spaces/"+customIDStr, aliceAuth.Token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete custom space: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, srv, "GET", "/api/spaces", bobToken, nil)
	_ = json.NewDecoder(rec.Body).Decode(&bobSpaces)
	if bobSpaces.CurrentSpaceID == customID || bobSpaces.CurrentSpaceID == 0 {
		t.Fatalf("expected bob current space to fall back after deletion, got %d", bobSpaces.CurrentSpaceID)
	}
}
