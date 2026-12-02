package handler_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func TestSMTPConfigInviteEmailAndSharePlanEmail(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")

	var sent []struct {
		cfg model.SMTPConfig
		msg mailer.Message
	}
	var failNext error
	srv.SetMailSender(func(cfg model.SMTPConfig, msg mailer.Message) error {
		if failNext != nil {
			err := failNext
			failNext = nil
			return err
		}
		sent = append(sent, struct {
			cfg model.SMTPConfig
			msg mailer.Message
		}{cfg: cfg, msg: msg})
		return nil
	})

	// 1. Register first user (admin).
	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":     "admin",
		"display_name": "家主",
		"password":     "password123",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("register admin: %d %s", rec.Code, rec.Body.String())
	}
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	adminToken := authResp.Token

	// Mail status should initially be disabled.
	rec = doJSON(t, srv, "GET", "/api/mail/status", adminToken, nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("expected mail status disabled, got %d %s", rec.Code, rec.Body.String())
	}

	// 2. Configure SMTP via PUT /api/admin/smtp.
	rec = doJSON(t, srv, "PUT", "/api/admin/smtp", adminToken, map[string]any{
		"enabled":    true,
		"host":       "smtp.example.com",
		"port":       465,
		"encryption": "ssl",
		"username":   "bot@example.com",
		"password":   "super-secret-pass",
		"from_email": "mealcraft@example.com",
		"from_name":  "MealCraft 厨房",
		"site_url":   "https://mealcraft.frytea.com",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update smtp: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "super-secret-pass") {
		t.Fatalf("SMTP password leaked in response: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"has_password":true`) {
		t.Fatalf("expected has_password=true, got %s", rec.Body.String())
	}

	// Updating without password must keep existing password intact.
	rec = doJSON(t, srv, "PUT", "/api/admin/smtp", adminToken, map[string]any{
		"enabled":    true,
		"host":       "smtp.example.com",
		"port":       465,
		"encryption": "ssl",
		"username":   "bot@example.com",
		"password":   "",
		"from_email": "mealcraft@example.com",
		"from_name":  "MealCraft 厨房",
		"site_url":   "https://mealcraft.frytea.com",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update smtp preserving password: %d %s", rec.Code, rec.Body.String())
	}

	// 3. Test SMTP endpoint should use preserved password.
	rec = doJSON(t, srv, "POST", "/api/admin/smtp/test", adminToken, map[string]any{
		"to": "verify@example.com",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("smtp test: %d %s", rec.Code, rec.Body.String())
	}
	if len(sent) != 1 || sent[0].cfg.Password != "super-secret-pass" || sent[0].msg.To[0] != "verify@example.com" {
		t.Fatalf("unexpected test email dispatch: %+v", sent)
	}

	// 4. Send exclusive invite email -> rolls back invite if SMTP fails.
	failNext = errors.New("smtp connection refused")
	rec = doJSON(t, srv, "POST", "/api/admin/invites/send", adminToken, map[string]any{
		"email":           "friend@example.com",
		"expires_in_days": 5,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on smtp failure, got %d %s", rec.Code, rec.Body.String())
	}
	invitesAfterFail, _ := st.ListInvites()
	if len(invitesAfterFail) != 0 {
		t.Fatalf("expected failed invite send to roll back invite code, got %+v", invitesAfterFail)
	}

	// Succeed sending exclusive invite email.
	rec = doJSON(t, srv, "POST", "/api/admin/invites/send", adminToken, map[string]any{
		"email":           "friend@example.com",
		"note":            "给妈妈用",
		"expires_in_days": 7,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("send invite email: %d %s", rec.Code, rec.Body.String())
	}
	var invResp struct {
		Invite model.InviteCode `json:"invite"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&invResp)
	if invResp.Invite.MaxUses != 1 || invResp.Invite.Code == "" {
		t.Fatalf("expected single-use exclusive invite, got %+v", invResp.Invite)
	}
	if len(sent) != 2 || !strings.Contains(sent[1].msg.HTML, "/?invite="+invResp.Invite.Code) {
		t.Fatalf("expected invite email containing link, got %+v", sent[len(sent)-1].msg)
	}

	// Verify the invited friend can register with the emailed code.
	rec = doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":    "mom",
		"password":    "password123",
		"invite_code": invResp.Invite.Code,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("friend registration with emailed invite failed: %d %s", rec.Code, rec.Body.String())
	}

	// 5. Create dish + plan and share plan to multiple emails.
	rec = doJSON(t, srv, "POST", "/api/dishes", adminToken, model.Dish{
		Name:      "西红柿炒鸡蛋",
		Category:  "半荤半素",
		MealTypes: []string{model.MealDinner},
		Ingredients: []model.DishIngredient{
			{Name: "番茄", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
			{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 3, Unit: "个"},
			{Name: "盐", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish: %d %s", rec.Code, rec.Body.String())
	}

	rec = doJSON(t, srv, "POST", "/api/plans", adminToken, map[string]any{
		"title":      "本周晚餐计划",
		"start_date": "2026-12-01",
		"slots": []model.SlotConfig{
			{DayOfWeek: 1, MealType: model.MealDinner, DishCount: 1},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create plan: %d %s", rec.Code, rec.Body.String())
	}
	var planResp struct {
		Plan model.MealPlan `json:"plan"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&planResp)

	rec = doJSON(t, srv, "POST", "/api/plans/"+strconv.FormatInt(planResp.Plan.ID, 10)+"/share-email", adminToken, map[string]any{
		"email":              "family1@example.com, family2@example.com",
		"note":               "记得买新鲜鸡蛋",
		"include_groceries":  true,
		"include_seasonings": false,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("share plan email: %d %s", rec.Code, rec.Body.String())
	}
	if len(sent) != 3 {
		t.Fatalf("expected 3rd email sent, got %d", len(sent))
	}
	planMail := sent[2].msg
	if len(planMail.To) != 2 || planMail.To[0] != "family1@example.com" || planMail.To[1] != "family2@example.com" {
		t.Fatalf("unexpected recipients: %+v", planMail.To)
	}
	if !strings.Contains(planMail.HTML, "本周晚餐计划") || !strings.Contains(planMail.HTML, "西红柿炒鸡蛋") || !strings.Contains(planMail.HTML, "番茄") {
		t.Fatalf("plan email missing expected content")
	}
	if strings.Contains(planMail.HTML, "调料（") {
		t.Fatalf("expected seasonings excluded when include_seasonings=false")
	}
	if !strings.Contains(planMail.HTML, "/plans/"+strconv.FormatInt(planResp.Plan.ID, 10)) {
		t.Fatalf("expected direct plan link in email")
	}
}
