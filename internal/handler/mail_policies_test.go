package handler_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/notify"
	"github.com/songtianlun/mealcraft/internal/store"
)

type mailRecorder struct {
	mu       sync.Mutex
	sent     []mailer.Message
	failFor  map[string]int // recipient -> remaining forced failures
	failures int
}

func (m *mailRecorder) send(_ model.SMTPConfig, msg mailer.Message) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, to := range msg.To {
		if m.failFor[to] > 0 {
			m.failFor[to]--
			m.failures++
			return errors.New("550 mailbox unavailable")
		}
	}
	m.sent = append(m.sent, msg)
	return nil
}

func (m *mailRecorder) count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sent)
}

type policyListResp struct {
	Policies []struct {
		ID            int64  `json:"id"`
		Kind          string `json:"kind"`
		Enabled       bool   `json:"enabled"`
		Weekday       int    `json:"weekday"`
		SendTime      string `json:"send_time"`
		RecipientMode string `json:"recipient_mode"`
		LastStatus    string `json:"last_status"`
		NextRunAt     string `json:"next_run_at"`
	} `json:"policies"`
	Candidates []struct {
		UserID      int64  `json:"user_id"`
		HasEmail    bool   `json:"has_email"`
		EmailMasked string `json:"email_masked"`
	} `json:"candidates"`
	MailEnabled bool `json:"mail_enabled"`
	CanEdit     bool `json:"can_edit"`
}

type mailLogsResp struct {
	Logs  []model.MailLog `json:"logs"`
	Total int             `json:"total"`
}

// nextSaturday returns a Saturday at least 2 days after real now, so policy/plan timestamps are in its past.
func nextSaturday(loc *time.Location) time.Time {
	d := time.Now().In(loc).AddDate(0, 0, 2)
	for d.Weekday() != time.Saturday {
		d = d.AddDate(0, 0, 1)
	}
	return time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, loc)
}

func TestScheduledMailPolicies(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()
	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")
	rec := &mailRecorder{failFor: map[string]int{}}
	srv.SetMailSender(rec.send)

	loc := time.FixedZone("CST", 8*3600)
	var clockMu sync.Mutex
	clock := time.Now()
	setNow := func(t time.Time) { clockMu.Lock(); clock = t; clockMu.Unlock() }
	srv.Notifier().SetClock(func() time.Time { clockMu.Lock(); defer clockMu.Unlock(); return clock }, loc)

	// Users: admin + member, both in the global family space.
	adminToken := registerUser(t, srv, "admin", "家主", "")
	inv := doJSON(t, srv, "POST", "/api/admin/invites", adminToken, map[string]any{"max_uses": 1, "expires_in_days": 7})
	var invResp struct {
		Invite model.InviteCode `json:"invite"`
	}
	_ = json.NewDecoder(inv.Body).Decode(&invResp)
	memberToken := registerUser(t, srv, "mom", "妈妈", invResp.Invite.Code)

	// Switch both to the global space.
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

	// Default policies exist, disabled, with the documented defaults.
	var pl policyListResp
	r = doJSON(t, srv, "GET", "/api/mail-policies", adminToken, nil)
	if r.Code != http.StatusOK {
		t.Fatalf("list policies: %d %s", r.Code, r.Body.String())
	}
	_ = json.NewDecoder(r.Body).Decode(&pl)
	if len(pl.Policies) != 2 {
		t.Fatalf("expected 2 default policies, got %+v", pl.Policies)
	}
	weekly, notice := pl.Policies[0], pl.Policies[1]
	if weekly.Kind != model.MailKindWeeklySummary || weekly.Weekday != 6 || weekly.SendTime != "20:00" || weekly.Enabled || weekly.RecipientMode != "all" {
		t.Fatalf("unexpected weekly default: %+v", weekly)
	}
	if notice.Kind != model.MailKindPlanNotice || notice.SendTime != "07:00" || notice.Enabled {
		t.Fatalf("unexpected plan notice default: %+v", notice)
	}

	// Emails: invalid rejected, valid saved and masked for other members.
	if r := doJSON(t, srv, "PUT", "/api/auth/email", adminToken, map[string]any{"email": "not-an-email"}); r.Code != http.StatusBadRequest {
		t.Fatalf("expected invalid email rejected, got %d", r.Code)
	}
	doJSON(t, srv, "PUT", "/api/auth/email", adminToken, map[string]any{"email": "dad@example.com"})
	doJSON(t, srv, "PUT", "/api/auth/email", memberToken, map[string]any{"email": "mom@example.com"})
	r = doJSON(t, srv, "GET", "/api/mail-policies", memberToken, nil)
	if strings.Contains(r.Body.String(), "mom@example.com") || !strings.Contains(r.Body.String(), "mo***@example.com") {
		t.Fatalf("emails must be masked in candidates: %s", r.Body.String())
	}

	// Configure SMTP and enable both policies.
	doJSON(t, srv, "PUT", "/api/admin/smtp", adminToken, map[string]any{
		"enabled": true, "host": "smtp.example.com", "port": 465, "encryption": "ssl",
		"username": "bot@example.com", "password": "x", "from_email": "bot@example.com", "site_url": "https://meal.example.com",
	})
	if r := doJSON(t, srv, "PUT", fmt.Sprintf("/api/mail-policies/%d", weekly.ID), adminToken, map[string]any{"send_time": "25:00"}); r.Code != http.StatusBadRequest {
		t.Fatalf("expected invalid time rejected, got %d", r.Code)
	}
	for _, id := range []int64{weekly.ID, notice.ID} {
		if r := doJSON(t, srv, "PUT", fmt.Sprintf("/api/mail-policies/%d", id), adminToken, map[string]any{"enabled": true}); r.Code != http.StatusOK {
			t.Fatalf("enable policy: %d %s", r.Code, r.Body.String())
		}
	}

	// Seed data: dishes, a meal log on the Saturday, and a plan starting that Saturday.
	sat := nextSaturday(loc)
	satStr := sat.Format("2006-01-02")
	doJSON(t, srv, "POST", "/api/dishes/seed-samples", adminToken, nil)
	if r := doJSON(t, srv, "POST", "/api/meal-logs", memberToken, map[string]any{"log_date": satStr, "meal_type": "lunch", "title": "番茄牛腩"}); r.Code != http.StatusCreated {
		t.Fatalf("create meal log: %d %s", r.Code, r.Body.String())
	}
	r = doJSON(t, srv, "POST", "/api/plans", adminToken, map[string]any{
		"title": "周末菜单", "start_date": satStr,
		"slots": []map[string]any{{"day_of_week": 6, "meal_type": "dinner", "dish_count": 2}},
	})
	if r.Code != http.StatusCreated {
		t.Fatalf("create plan: %d %s", r.Code, r.Body.String())
	}

	// 06:59 Saturday: nothing is due yet.
	setNow(sat.Add(6*time.Hour + 59*time.Minute))
	srv.Notifier().Tick()
	if rec.count() != 0 {
		t.Fatalf("nothing should be sent before 07:00, got %d", rec.count())
	}

	// 07:00: plan notice goes to both members (one message per recipient); mom's first attempt fails.
	rec.failFor["mom@example.com"] = 1
	setNow(sat.Add(7 * time.Hour))
	srv.Notifier().Tick()
	if rec.count() != 1 || rec.failures != 1 {
		t.Fatalf("expected 1 sent + 1 failure at 07:00, got sent=%d failures=%d", rec.count(), rec.failures)
	}
	if !strings.Contains(rec.sent[0].Subject, "今天开始：周末菜单") || len(rec.sent[0].To) != 1 {
		t.Fatalf("unexpected plan notice: %+v", rec.sent[0].Subject)
	}

	// Ticking again immediately must not resend (dedupe) nor retry (backoff).
	srv.Notifier().Tick()
	if rec.count() != 1 {
		t.Fatalf("duplicate delivery detected: %d", rec.count())
	}

	// After backoff, only the failed recipient is retried.
	setNow(sat.Add(7*time.Hour + notify.RetryBackoff + time.Minute))
	srv.Notifier().Tick()
	if rec.count() != 2 || rec.sent[1].To[0] != "mom@example.com" {
		t.Fatalf("expected retry to mom only, got %d %+v", rec.count(), rec.sent)
	}
	srv.Notifier().Tick()
	if rec.count() != 2 {
		t.Fatalf("no more deliveries expected after success, got %d", rec.count())
	}

	// 20:00 Saturday: weekly summary to both, exactly once.
	setNow(sat.Add(20*time.Hour + 30*time.Second))
	srv.Notifier().Tick()
	srv.Notifier().Tick()
	if rec.count() != 4 {
		t.Fatalf("expected 2 weekly summaries, total 4; got %d", rec.count())
	}
	summary := rec.sent[2]
	if !strings.Contains(summary.Subject, "每周餐饮总结") || !strings.Contains(summary.HTML, "番茄牛腩") || !strings.Contains(summary.HTML, "周末菜单") {
		t.Fatalf("weekly summary content unexpected: %s", summary.Subject)
	}

	// Catch-up: a server that was down past the 12h window does not send stale summaries next week.
	setNow(sat.AddDate(0, 0, 7).Add(20*time.Hour + notify.CatchUpWindow + time.Hour))
	srv.Notifier().Tick()
	if rec.count() != 4 {
		t.Fatalf("stale occurrence should not be delivered, got %d", rec.count())
	}

	// Selected recipients: only mom + an extra address; non-member ids are rejected.
	if r := doJSON(t, srv, "PUT", fmt.Sprintf("/api/mail-policies/%d", weekly.ID), adminToken, map[string]any{
		"recipient_mode": "selected", "recipient_user_ids": []int64{99999},
	}); r.Code != http.StatusBadRequest {
		t.Fatalf("non-member recipient must be rejected, got %d", r.Code)
	}
	var me struct {
		User model.User `json:"user"`
	}
	_ = json.NewDecoder(doJSON(t, srv, "GET", "/api/auth/me", memberToken, nil).Body).Decode(&me)
	momID := me.User.ID
	if me.User.Email != "mom@example.com" {
		t.Fatalf("expected own email in /me, got %+v", me.User)
	}
	if r := doJSON(t, srv, "PUT", fmt.Sprintf("/api/mail-policies/%d", weekly.ID), adminToken, map[string]any{
		"recipient_mode": "selected", "recipient_user_ids": []int64{momID}, "extra_emails": []string{"grandma@example.com"},
	}); r.Code != http.StatusOK {
		t.Fatalf("update recipients: %d %s", r.Code, r.Body.String())
	}

	// Manual run sends immediately to the selected recipients.
	before := rec.count()
	r = doJSON(t, srv, "POST", fmt.Sprintf("/api/mail-policies/%d/run", weekly.ID), adminToken, nil)
	if r.Code != http.StatusOK {
		t.Fatalf("manual run: %d %s", r.Code, r.Body.String())
	}
	got := map[string]bool{}
	for _, m := range rec.sent[before:] {
		got[m.To[0]] = true
	}
	if len(got) != 2 || !got["mom@example.com"] || !got["grandma@example.com"] {
		t.Fatalf("manual run recipients unexpected: %+v", got)
	}

	// Audit log for the space contains every attempt, including the failure.
	r = doJSON(t, srv, "GET", "/api/mail-logs?limit=100", memberToken, nil)
	var logs mailLogsResp
	_ = json.NewDecoder(r.Body).Decode(&logs)
	var success, failed, manual int
	for _, l := range logs.Logs {
		switch l.Status {
		case model.MailStatusSuccess:
			success++
		case model.MailStatusFailed:
			failed++
		}
		if l.Trigger == model.MailTriggerManual {
			manual++
		}
	}
	if success != 6 || failed != 1 || manual != 2 {
		t.Fatalf("unexpected audit counts success=%d failed=%d manual=%d: %+v", success, failed, manual, logs.Logs)
	}
	r = doJSON(t, srv, "GET", "/api/mail-logs?status=failed", memberToken, nil)
	_ = json.NewDecoder(r.Body).Decode(&logs)
	if logs.Total != 1 || !strings.Contains(logs.Logs[0].Error, "550") {
		t.Fatalf("failed filter unexpected: %+v", logs)
	}

	// Admin audit endpoint is admin-only.
	if r := doJSON(t, srv, "GET", "/api/admin/mail-logs", memberToken, nil); r.Code != http.StatusForbidden {
		t.Fatalf("admin logs should be forbidden for members, got %d", r.Code)
	}
	if r := doJSON(t, srv, "GET", "/api/admin/mail-logs", adminToken, nil); r.Code != http.StatusOK {
		t.Fatalf("admin logs: %d", r.Code)
	}
}

func TestScheduledMailSkipsWhenSMTPDisabled(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()
	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")
	rec := &mailRecorder{failFor: map[string]int{}}
	srv.SetMailSender(rec.send)
	loc := time.FixedZone("CST", 8*3600)
	sat := nextSaturday(loc)
	now := sat.Add(20 * time.Hour)
	srv.Notifier().SetClock(func() time.Time { return now }, loc)

	token := registerUser(t, srv, "solo", "Solo", "")
	doJSON(t, srv, "PUT", "/api/auth/email", token, map[string]any{"email": "solo@example.com"})
	var pl policyListResp
	r := doJSON(t, srv, "GET", "/api/mail-policies", token, nil)
	_ = json.NewDecoder(r.Body).Decode(&pl)
	doJSON(t, srv, "PUT", fmt.Sprintf("/api/mail-policies/%d", pl.Policies[0].ID), token, map[string]any{"enabled": true})

	// Up to MaxAttempts skipped attempts are recorded (with backoff), then the occurrence is abandoned.
	for i := 0; i < notify.MaxAttempts+2; i++ {
		srv.Notifier().Tick()
		now = now.Add(notify.RetryBackoff + time.Second)
	}
	if rec.count() != 0 {
		t.Fatalf("no mail must be sent while SMTP disabled")
	}
	r = doJSON(t, srv, "GET", "/api/mail-logs", token, nil)
	var logs mailLogsResp
	_ = json.NewDecoder(r.Body).Decode(&logs)
	if logs.Total != notify.MaxAttempts {
		t.Fatalf("expected %d skipped attempts, got %d", notify.MaxAttempts, logs.Total)
	}
	for _, l := range logs.Logs {
		if l.Status != model.MailStatusSkipped || !strings.Contains(l.Error, "SMTP") {
			t.Fatalf("unexpected log: %+v", l)
		}
	}
}

func TestLastWeeklyOccurrence(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	// 2026-12-12 is a Saturday.
	cases := []struct {
		now  time.Time
		want string
	}{
		{time.Date(2026, 12, 12, 20, 0, 0, 0, loc), "2026-12-12 20:00"},
		{time.Date(2026, 12, 12, 19, 59, 0, 0, loc), "2026-12-05 20:00"},
		{time.Date(2026, 12, 13, 1, 0, 0, 0, loc), "2026-12-12 20:00"},
		{time.Date(2026, 12, 18, 23, 0, 0, 0, loc), "2026-12-12 20:00"},
	}
	for _, c := range cases {
		got := notify.LastWeeklyOccurrence(c.now, 6, 20, 0).Format("2006-01-02 15:04")
		if got != c.want {
			t.Errorf("now=%s got %s want %s", c.now, got, c.want)
		}
	}
	// Sunday = 7.
	if got := notify.LastWeeklyOccurrence(time.Date(2026, 12, 14, 9, 0, 0, 0, loc), 7, 8, 0).Format("2006-01-02"); got != "2026-12-13" {
		t.Errorf("sunday occurrence got %s", got)
	}
}

func registerUser(t *testing.T, srv http.Handler, username, display, invite string) string {
	t.Helper()
	body := map[string]string{"username": username, "display_name": display, "password": "password123"}
	if invite != "" {
		body["invite_code"] = invite
	}
	r := doJSON(t, srv, "POST", "/api/auth/register", "", body)
	if r.Code != http.StatusCreated {
		t.Fatalf("register %s: %d %s", username, r.Code, r.Body.String())
	}
	var resp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(r.Body).Decode(&resp)
	return resp.Token
}
