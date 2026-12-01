package handler_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func newTestServer(t *testing.T) *handler.Server {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	secret, err := st.EnsureJWTSecret("")
	if err != nil {
		t.Fatalf("jwt secret: %v", err)
	}
	return handler.NewServer(st, auth.NewManager(secret), false, "test")
}

func doJSON(t *testing.T, srv http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode json: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestFirstUserAdminAndRegistrationControls(t *testing.T) {
	srv := newTestServer(t)

	// 1. Initially has_admin is false.
	rec := doJSON(t, srv, "GET", "/api/auth/status", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status code: %d", rec.Code)
	}
	var st model.AuthStatus
	_ = json.NewDecoder(rec.Body).Decode(&st)
	if st.HasAdmin {
		t.Fatal("expected has_admin=false initially")
	}

	// 2. First user registers and becomes admin automatically.
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":     "alice",
		"display_name": "Alice Admin",
		"password":     "secret123",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("register first user failed: %d %s", rec.Code, rec.Body.String())
	}
	var authResp struct {
		User  model.User `json:"user"`
		Token string     `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	if authResp.User.Role != model.RoleAdmin {
		t.Fatalf("expected first user to be admin, got %s", authResp.User.Role)
	}
	adminToken := authResp.Token

	// 3. Second user cannot register without invite when allow_registration=false & allow_invite_registration=true.
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "bob",
		"password": "password123",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when invite required, got %d %s", rec.Code, rec.Body.String())
	}

	// 4. Admin generates an invite code with max_uses=1.
	rec = doJSON(t, srv, "POST", "/api/admin/invites", adminToken, map[string]any{
		"note":            "家人邀请",
		"max_uses":        1,
		"expires_in_days": 7,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create invite failed: %d %s", rec.Code, rec.Body.String())
	}
	var invResp struct {
		Invite model.InviteCode `json:"invite"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&invResp)
	if invResp.Invite.Code == "" {
		t.Fatal("expected non-empty invite code")
	}

	// 5. Bob registers with the invite code.
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":    "bob",
		"password":    "password123",
		"invite_code": invResp.Invite.Code,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("invite register failed: %d %s", rec.Code, rec.Body.String())
	}
	var bobResp struct {
		User  model.User `json:"user"`
		Token string     `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&bobResp)
	if bobResp.User.Role != model.RoleUser {
		t.Fatalf("expected second user role=user, got %s", bobResp.User.Role)
	}

	// 6. Regular user cannot access admin endpoints.
	rec = doJSON(t, srv, "GET", "/api/admin/users", bobResp.Token, nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin, got %d", rec.Code)
	}

	// 7. Reusing exhausted invite code fails.
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":    "charlie",
		"password":    "password123",
		"invite_code": invResp.Invite.Code,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for exhausted invite, got %d %s", rec.Code, rec.Body.String())
	}

	// 8. Admin directly creates a user.
	rec = doJSON(t, srv, "POST", "/api/admin/users", adminToken, map[string]string{
		"username":     "charlie",
		"display_name": "Charlie",
		"password":     "password123",
		"role":         "user",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("admin create user failed: %d %s", rec.Code, rec.Body.String())
	}

	// 9. Admin enables open registration -> open signup works.
	rec = doJSON(t, srv, "PUT", "/api/admin/settings", adminToken, map[string]bool{
		"allow_registration":        true,
		"allow_invite_registration": true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update settings failed: %d", rec.Code)
	}
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "dave",
		"password": "password123",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("open register failed: %d %s", rec.Code, rec.Body.String())
	}

	// 10. Admin disables both open and invite registration -> registration blocked.
	rec = doJSON(t, srv, "PUT", "/api/admin/settings", adminToken, map[string]bool{
		"allow_registration":        false,
		"allow_invite_registration": false,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("disable settings failed: %d", rec.Code)
	}
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "eve",
		"password": "password123",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when registration fully closed, got %d", rec.Code)
	}

	// 11. Admin cannot demote or delete themselves as last admin.
	rec = doJSON(t, srv, "DELETE", "/api/admin/users/"+strconv.FormatInt(authResp.User.ID, 10), adminToken, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 deleting self, got %d", rec.Code)
	}
}

func TestDishesPlannerAndGroceryFlow(t *testing.T) {
	srv := newTestServer(t)

	// Register user
	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username": "chef",
		"password": "password123",
	})
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	token := authResp.Token

	// Create 2 dishes with overlapping ingredients
	rec = doJSON(t, srv, "POST", "/api/dishes", token, model.Dish{
		Name:      "西红柿炒鸡蛋",
		Category:  "半荤半素",
		MealTypes: []string{model.MealLunch, model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "番茄", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
			{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 3, Unit: "个"},
			{Name: "盐", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish 1 failed: %d %s", rec.Code, rec.Body.String())
	}

	rec = doJSON(t, srv, "POST", "/api/dishes", token, model.Dish{
		Name:      "蛋炒饭",
		Category:  "主食",
		MealTypes: []string{model.MealLunch, model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
			{Name: "米饭", Kind: model.KindIngredient, Quantity: 300, Unit: "g"},
			{Name: "盐", Kind: model.KindSeasoning, Quantity: 2, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish 2 failed: %d %s", rec.Code, rec.Body.String())
	}

	// Create a weekly plan: Mon-Fri dinner (1 dish) + Sat-Sun lunch (2 dishes)
	rec = doJSON(t, srv, "POST", "/api/plans", token, map[string]any{
		"title": "下周采购计划",
		"slots": []model.SlotConfig{
			{DayOfWeek: 1, MealType: model.MealDinner, DishCount: 1},
			{DayOfWeek: 2, MealType: model.MealDinner, DishCount: 1},
			{DayOfWeek: 3, MealType: model.MealDinner, DishCount: 1},
			{DayOfWeek: 4, MealType: model.MealDinner, DishCount: 1},
			{DayOfWeek: 5, MealType: model.MealDinner, DishCount: 1},
			{DayOfWeek: 6, MealType: model.MealLunch, DishCount: 2},
			{DayOfWeek: 7, MealType: model.MealLunch, DishCount: 2},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create plan failed: %d %s", rec.Code, rec.Body.String())
	}
	var planResp struct {
		Plan model.MealPlan `json:"plan"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&planResp)
	if planResp.Plan.Status != model.PlanDraft {
		t.Fatalf("expected draft status, got %s", planResp.Plan.Status)
	}
	if len(planResp.Plan.Items) != 9 {
		t.Fatalf("expected 9 plan items, got %d", len(planResp.Plan.Items))
	}
	if len(planResp.Plan.Groceries) == 0 {
		t.Fatal("expected aggregated groceries")
	}

	// Confirm the plan
	planID := strconv.FormatInt(planResp.Plan.ID, 10)
	rec = doJSON(t, srv, "POST", "/api/plans/"+planID+"/confirm", token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("confirm plan failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.NewDecoder(rec.Body).Decode(&planResp)
	if planResp.Plan.Status != model.PlanConfirmed {
		t.Fatalf("expected confirmed status, got %s", planResp.Plan.Status)
	}

	// Toggle grocery item check and verify persistence
	firstKey := planResp.Plan.Groceries[0].Key
	rec = doJSON(t, srv, "PUT", "/api/plans/"+planID+"/groceries/check", token, map[string]any{
		"key":     firstKey,
		"checked": true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("toggle grocery check failed: %d", rec.Code)
	}

	rec = doJSON(t, srv, "GET", "/api/plans/"+planID, token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("get plan failed: %d", rec.Code)
	}
	_ = json.NewDecoder(rec.Body).Decode(&planResp)
	if !planResp.Plan.Groceries[0].Checked {
		t.Fatalf("expected grocery item %s to remain checked", firstKey)
	}
}
