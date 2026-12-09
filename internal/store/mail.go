package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// DefaultMailPolicy returns the built-in default for a policy kind.
// 每周餐饮总结：周六 20:00；菜谱通知：规划起始日 07:00；默认发送给空间所有成员。
func DefaultMailPolicy(spaceID int64, kind string) model.MailPolicy {
	p := model.MailPolicy{
		SpaceID:          spaceID,
		Kind:             kind,
		Enabled:          false,
		RecipientMode:    model.MailRecipientsAll,
		RecipientUserIDs: []int64{},
		ExtraEmails:      []string{},
	}
	switch kind {
	case model.MailKindWeeklySummary:
		p.Weekday = 6
		p.SendTime = "20:00"
	case model.MailKindPlanNotice:
		p.Weekday = 0
		p.SendTime = "07:00"
	}
	return p
}

// MailPolicyKinds lists scheduled policy kinds in display order.
var MailPolicyKinds = []string{model.MailKindWeeklySummary, model.MailKindPlanNotice}

// IsMailPolicyKind reports whether kind is a schedulable policy kind.
func IsMailPolicyKind(kind string) bool {
	for _, k := range MailPolicyKinds {
		if k == kind {
			return true
		}
	}
	return false
}

// ParseSendTime validates "HH:MM" and returns hour and minute.
func ParseSendTime(raw string) (int, int, error) {
	var h, m int
	raw = strings.TrimSpace(raw)
	if len(raw) != 5 || raw[2] != ':' {
		return 0, 0, errors.New("发送时间格式应为 HH:MM")
	}
	if _, err := fmt.Sscanf(raw, "%02d:%02d", &h, &m); err != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, 0, errors.New("发送时间格式应为 HH:MM")
	}
	return h, m, nil
}

// EnsureDefaultMailPolicies creates missing default policies for a space without touching existing ones.
func (s *Store) EnsureDefaultMailPolicies(spaceID int64) error {
	now := time.Now().UTC()
	for _, kind := range MailPolicyKinds {
		d := DefaultMailPolicy(spaceID, kind)
		if _, err := s.db.Exec(
			`INSERT OR IGNORE INTO mail_policies (space_id, kind, enabled, weekday, send_time, recipient_mode, recipient_user_ids, extra_emails, created_at, updated_at)
			 VALUES (?, ?, 0, ?, ?, ?, '[]', '[]', ?, ?)`,
			spaceID, kind, d.Weekday, d.SendTime, d.RecipientMode, now, now,
		); err != nil {
			return err
		}
	}
	return nil
}

const mailPolicyCols = `id, space_id, kind, enabled, weekday, send_time, recipient_mode, recipient_user_ids, extra_emails,
	last_run_at, last_status, last_error, COALESCE(updated_by, 0), created_at, updated_at`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanMailPolicy(row rowScanner) (model.MailPolicy, error) {
	var p model.MailPolicy
	var enabled int
	var ids, extras string
	var lastRun sql.NullTime
	if err := row.Scan(&p.ID, &p.SpaceID, &p.Kind, &enabled, &p.Weekday, &p.SendTime, &p.RecipientMode, &ids, &extras,
		&lastRun, &p.LastStatus, &p.LastError, &p.UpdatedBy, &p.CreatedAt, &p.UpdatedAt); err != nil {
		return p, err
	}
	p.Enabled = enabled != 0
	p.RecipientUserIDs = parseInt64List(ids)
	p.ExtraEmails = parseStringList(extras)
	if lastRun.Valid {
		t := lastRun.Time
		p.LastRunAt = &t
	}
	return p, nil
}

// ListMailPolicies returns all scheduled policies of a space, creating defaults on first access.
func (s *Store) ListMailPolicies(spaceID int64) ([]model.MailPolicy, error) {
	if err := s.EnsureDefaultMailPolicies(spaceID); err != nil {
		return nil, err
	}
	rows, err := s.db.Query(`SELECT `+mailPolicyCols+` FROM mail_policies WHERE space_id = ?
		ORDER BY CASE kind WHEN 'weekly_summary' THEN 1 WHEN 'plan_notice' THEN 2 ELSE 3 END, id`, spaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.MailPolicy, 0, 2)
	for rows.Next() {
		p, err := scanMailPolicy(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetMailPolicy returns a single policy scoped to a space.
func (s *Store) GetMailPolicy(spaceID, policyID int64) (model.MailPolicy, error) {
	p, err := scanMailPolicy(s.db.QueryRow(`SELECT `+mailPolicyCols+` FROM mail_policies WHERE id = ? AND space_id = ?`, policyID, spaceID))
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	return p, err
}

// ListEnabledMailPolicies returns every enabled policy across all spaces (scheduler use).
func (s *Store) ListEnabledMailPolicies() ([]model.MailPolicy, error) {
	rows, err := s.db.Query(`SELECT ` + mailPolicyCols + ` FROM mail_policies WHERE enabled = 1 ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.MailPolicy, 0)
	for rows.Next() {
		p, err := scanMailPolicy(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// UpdateMailPolicy persists user-editable fields of a policy.
func (s *Store) UpdateMailPolicy(actorID int64, p model.MailPolicy) (model.MailPolicy, error) {
	if p.RecipientUserIDs == nil {
		p.RecipientUserIDs = []int64{}
	}
	if p.ExtraEmails == nil {
		p.ExtraEmails = []string{}
	}
	ids, _ := json.Marshal(p.RecipientUserIDs)
	extras, _ := json.Marshal(p.ExtraEmails)
	enabled := 0
	if p.Enabled {
		enabled = 1
	}
	res, err := s.db.Exec(
		`UPDATE mail_policies SET enabled = ?, weekday = ?, send_time = ?, recipient_mode = ?, recipient_user_ids = ?, extra_emails = ?,
		 updated_by = ?, updated_at = ? WHERE id = ? AND space_id = ?`,
		enabled, p.Weekday, p.SendTime, p.RecipientMode, string(ids), string(extras), actorID, time.Now().UTC(), p.ID, p.SpaceID,
	)
	if err != nil {
		return p, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return p, ErrNotFound
	}
	return s.GetMailPolicy(p.SpaceID, p.ID)
}

// RecordMailPolicyRun stores the latest run outcome on the policy row.
func (s *Store) RecordMailPolicyRun(policyID int64, at time.Time, status, errMsg string) error {
	_, err := s.db.Exec(`UPDATE mail_policies SET last_run_at = ?, last_status = ?, last_error = ? WHERE id = ?`,
		at.UTC(), status, truncate(errMsg, 500), policyID)
	return err
}

// ListMailRecipientCandidates lists members of a space along with their notification email state.
func (s *Store) ListMailRecipientCandidates(spaceID int64) ([]model.MailRecipientCandidate, error) {
	rows, err := s.db.Query(
		`SELECT u.id, u.username, u.display_name, u.email, u.disabled, sm.role
		 FROM space_members sm JOIN users u ON u.id = sm.user_id
		 WHERE sm.space_id = ?
		 ORDER BY CASE sm.role WHEN 'owner' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, sm.joined_at`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.MailRecipientCandidate, 0)
	for rows.Next() {
		var c model.MailRecipientCandidate
		var disabled int
		if err := rows.Scan(&c.UserID, &c.Username, &c.DisplayName, &c.Email, &disabled, &c.Role); err != nil {
			return nil, err
		}
		c.Disabled = disabled != 0
		c.Email = strings.TrimSpace(c.Email)
		c.HasEmail = c.Email != ""
		c.EmailMasked = MaskEmail(c.Email)
		out = append(out, c)
	}
	return out, rows.Err()
}

// MaskEmail hides most of the local part of an address, e.g. "alice@example.com" -> "al***@example.com".
func MaskEmail(email string) string {
	email = strings.TrimSpace(email)
	at := strings.LastIndex(email, "@")
	if at <= 0 {
		return ""
	}
	local, domain := email[:at], email[at:]
	keep := 2
	if len([]rune(local)) <= 2 {
		keep = 1
	}
	r := []rune(local)
	return string(r[:keep]) + "***" + domain
}

// InsertMailLog appends an audit record for an outbound email attempt.
func (s *Store) InsertMailLog(l model.MailLog) (model.MailLog, error) {
	if l.Recipients == nil {
		l.Recipients = []string{}
	}
	if l.CreatedAt.IsZero() {
		l.CreatedAt = time.Now().UTC()
	}
	if l.Attempt <= 0 {
		l.Attempt = 1
	}
	l.Error = truncate(l.Error, 1000)
	l.Subject = truncate(l.Subject, 300)
	rcpts, _ := json.Marshal(l.Recipients)
	res, err := s.db.Exec(
		`INSERT INTO mail_logs (space_id, policy_id, plan_id, kind, trigger, status, subject, recipients, error, dedupe_key, attempt, duration_ms, triggered_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		l.SpaceID, l.PolicyID, l.PlanID, l.Kind, l.Trigger, l.Status, l.Subject, string(rcpts), l.Error, l.DedupeKey,
		l.Attempt, l.DurationMs, l.TriggeredBy, l.CreatedAt.UTC(),
	)
	if err != nil {
		return l, err
	}
	l.ID, _ = res.LastInsertId()
	return l, nil
}

// MailDeliveryState summarizes previous attempts for a scheduled delivery identified by dedupeKey.
type MailDeliveryState struct {
	Delivered     bool // a successful delivery already exists
	Attempts      int  // number of non-successful attempts (failed + skipped)
	LastAttemptAt time.Time
}

// GetMailDeliveryState returns the delivery state for a scheduled dedupe key.
func (s *Store) GetMailDeliveryState(dedupeKey string) (MailDeliveryState, error) {
	var st MailDeliveryState
	if dedupeKey == "" {
		return st, nil
	}
	var success, attempts int
	err := s.db.QueryRow(
		`SELECT COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0),
		        COALESCE(SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END), 0)
		 FROM mail_logs WHERE dedupe_key = ? AND trigger = 'schedule'`,
		dedupeKey,
	).Scan(&success, &attempts)
	if err != nil {
		return st, err
	}
	st.Delivered = success > 0
	st.Attempts = attempts
	if attempts > 0 {
		var last time.Time
		err := s.db.QueryRow(
			`SELECT created_at FROM mail_logs WHERE dedupe_key = ? AND trigger = 'schedule' AND status != 'success'
			 ORDER BY created_at DESC, id DESC LIMIT 1`,
			dedupeKey,
		).Scan(&last)
		if err != nil {
			return st, err
		}
		st.LastAttemptAt = last
	}
	return st, nil
}

// MailLogFilter narrows mail audit log listings.
type MailLogFilter struct {
	SpaceID int64 // 0 = all spaces (admin)
	Kind    string
	Status  string
	Limit   int
	Offset  int
}

// ListMailLogs returns audit records (newest first) plus the total matching count.
func (s *Store) ListMailLogs(f MailLogFilter) ([]model.MailLog, int, error) {
	where := []string{"1=1"}
	args := []any{}
	if f.SpaceID > 0 {
		where = append(where, "l.space_id = ?")
		args = append(args, f.SpaceID)
	}
	if f.Kind != "" {
		where = append(where, "l.kind = ?")
		args = append(args, f.Kind)
	}
	if f.Status != "" {
		where = append(where, "l.status = ?")
		args = append(args, f.Status)
	}
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 50
	}
	if f.Offset < 0 {
		f.Offset = 0
	}
	cond := strings.Join(where, " AND ")

	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM mail_logs l WHERE `+cond, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := s.db.Query(
		`SELECT l.id, l.space_id, COALESCE(sp.name, ''), l.policy_id, l.plan_id, l.kind, l.trigger, l.status, l.subject, l.recipients,
		        l.error, l.dedupe_key, l.attempt, l.duration_ms, l.triggered_by, COALESCE(NULLIF(u.display_name, ''), u.username, ''), l.created_at
		 FROM mail_logs l
		 LEFT JOIN spaces sp ON sp.id = l.space_id
		 LEFT JOIN users u ON u.id = l.triggered_by
		 WHERE `+cond+` ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`,
		append(args, f.Limit, f.Offset)...,
	)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]model.MailLog, 0)
	for rows.Next() {
		var l model.MailLog
		var rcpts string
		if err := rows.Scan(&l.ID, &l.SpaceID, &l.SpaceName, &l.PolicyID, &l.PlanID, &l.Kind, &l.Trigger, &l.Status, &l.Subject, &rcpts,
			&l.Error, &l.DedupeKey, &l.Attempt, &l.DurationMs, &l.TriggeredBy, &l.TriggeredByName, &l.CreatedAt); err != nil {
			return nil, 0, err
		}
		l.Recipients = parseStringList(rcpts)
		out = append(out, l)
	}
	return out, total, rows.Err()
}

// PruneMailLogs deletes audit records older than the cutoff, returning the number removed.
func (s *Store) PruneMailLogs(before time.Time) (int64, error) {
	res, err := s.db.Exec(`DELETE FROM mail_logs WHERE created_at < ?`, before.UTC())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func truncate(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}

// GetSpaceName returns the display name of a space (empty if not found).
func (s *Store) GetSpaceName(spaceID int64) (string, error) {
	var name string
	err := s.db.QueryRow(`SELECT name FROM spaces WHERE id = ?`, spaceID).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return name, err
}
