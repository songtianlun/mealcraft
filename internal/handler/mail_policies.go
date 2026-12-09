package handler

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/notify"
	"github.com/songtianlun/mealcraft/internal/store"
)

type mailPolicyView struct {
	model.MailPolicy
	NextRunAt *time.Time `json:"next_run_at,omitempty"`
}

func (s *Server) handleUpdateMyEmail(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	email := strings.TrimSpace(req.Email)
	if email != "" {
		parsed, err := mailer.ParseEmails([]string{email}, 1)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		email = parsed[0]
	}
	u := currentUser(r)
	if err := s.store.UpdateUserEmail(u.ID, email); err != nil {
		writeError(w, http.StatusInternalServerError, "保存邮箱失败")
		return
	}
	u.Email = email
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

func (s *Server) handleListMailPolicies(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	policies, err := s.store.ListMailPolicies(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取定时邮件策略失败")
		return
	}
	cands, err := s.store.ListMailRecipientCandidates(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取空间成员失败")
		return
	}
	smtpCfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取邮件服务状态失败")
		return
	}
	role, _ := s.store.GetUserSpaceRole(currentUser(r).ID, spaceID)

	loc := s.notifier.Location()
	now := time.Now().In(loc)
	views := make([]mailPolicyView, 0, len(policies))
	for _, p := range policies {
		v := mailPolicyView{MailPolicy: p}
		if p.Enabled {
			v.NextRunAt = notify.NextRunAt(p, now)
		}
		views = append(views, v)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"policies":     views,
		"candidates":   cands,
		"mail_enabled": mailer.IsReady(smtpCfg),
		"timezone":     loc.String(),
		"can_edit":     model.CanEditSpace(role),
	})
}

func (s *Server) handleUpdateMailPolicy(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	existing, err := s.store.GetMailPolicy(spaceID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "定时邮件策略不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取定时邮件策略失败")
		return
	}

	var req struct {
		Enabled          *bool     `json:"enabled"`
		Weekday          *int      `json:"weekday"`
		SendTime         *string   `json:"send_time"`
		RecipientMode    *string   `json:"recipient_mode"`
		RecipientUserIDs *[]int64  `json:"recipient_user_ids"`
		ExtraEmails      *[]string `json:"extra_emails"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	next := existing
	if req.Enabled != nil {
		next.Enabled = *req.Enabled
	}
	if req.Weekday != nil {
		if existing.Kind == model.MailKindWeeklySummary && (*req.Weekday < 1 || *req.Weekday > 7) {
			writeError(w, http.StatusBadRequest, "发送星期需在周一至周日之间")
			return
		}
		if existing.Kind == model.MailKindWeeklySummary {
			next.Weekday = *req.Weekday
		}
	}
	if req.SendTime != nil {
		h, m, err := store.ParseSendTime(*req.SendTime)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		next.SendTime = formatHM(h, m)
	}
	if req.RecipientMode != nil {
		switch *req.RecipientMode {
		case model.MailRecipientsAll, model.MailRecipientsSelected:
			next.RecipientMode = *req.RecipientMode
		default:
			writeError(w, http.StatusBadRequest, "无效的收件人模式")
			return
		}
	}
	if req.RecipientUserIDs != nil {
		cands, err := s.store.ListMailRecipientCandidates(spaceID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "获取空间成员失败")
			return
		}
		members := make(map[int64]bool, len(cands))
		for _, c := range cands {
			members[c.UserID] = true
		}
		ids := make([]int64, 0, len(*req.RecipientUserIDs))
		seen := map[int64]bool{}
		for _, uid := range *req.RecipientUserIDs {
			if !members[uid] {
				writeError(w, http.StatusBadRequest, "只能选择当前空间内的成员作为收件人")
				return
			}
			if !seen[uid] {
				seen[uid] = true
				ids = append(ids, uid)
			}
		}
		next.RecipientUserIDs = ids
	}
	if req.ExtraEmails != nil {
		extras := make([]string, 0)
		nonEmpty := false
		for _, e := range *req.ExtraEmails {
			if strings.TrimSpace(e) != "" {
				nonEmpty = true
			}
		}
		if nonEmpty {
			parsed, err := mailer.ParseEmails(*req.ExtraEmails, 20)
			if err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			extras = parsed
		}
		next.ExtraEmails = extras
	}
	if next.RecipientMode == model.MailRecipientsSelected && len(next.RecipientUserIDs) == 0 && len(next.ExtraEmails) == 0 {
		writeError(w, http.StatusBadRequest, "指定收件人模式下，请至少选择一位成员或填写一个邮箱")
		return
	}

	saved, err := s.store.UpdateMailPolicy(currentUser(r).ID, next)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存定时邮件策略失败")
		return
	}
	v := mailPolicyView{MailPolicy: saved}
	if saved.Enabled {
		v.NextRunAt = notify.NextRunAt(saved, time.Now().In(s.notifier.Location()))
	}
	writeJSON(w, http.StatusOK, map[string]any{"policy": v})
}

func (s *Server) handleRunMailPolicy(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req struct {
		PlanID int64 `json:"plan_id"`
	}
	if r.ContentLength != 0 {
		if err := decodeJSON(r, &req); err != nil {
			writeError(w, http.StatusBadRequest, "请求格式错误")
			return
		}
	}
	p, err := s.store.GetMailPolicy(spaceID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "定时邮件策略不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取定时邮件策略失败")
		return
	}
	res, err := s.notifier.RunNow(p, currentUser(r).ID, req.PlanID)
	if err != nil {
		switch {
		case errors.Is(err, notify.ErrNothingToSend):
			writeError(w, http.StatusBadRequest, "当前空间还没有可通知的菜谱规划")
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
		default:
			writeError(w, http.StatusInternalServerError, "执行定时邮件策略失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleListMailLogs(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	f := parseMailLogFilter(r)
	f.SpaceID = spaceID
	s.writeMailLogs(w, f)
}

func (s *Server) handleAdminListMailLogs(w http.ResponseWriter, r *http.Request) {
	f := parseMailLogFilter(r)
	if raw := r.URL.Query().Get("space_id"); raw != "" {
		if id, err := strconv.ParseInt(raw, 10, 64); err == nil && id > 0 {
			f.SpaceID = id
		}
	}
	s.writeMailLogs(w, f)
}

func (s *Server) writeMailLogs(w http.ResponseWriter, f store.MailLogFilter) {
	logs, total, err := s.store.ListMailLogs(f)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取邮件发送记录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": logs, "total": total})
}

func parseMailLogFilter(r *http.Request) store.MailLogFilter {
	q := r.URL.Query()
	f := store.MailLogFilter{
		Kind:   strings.TrimSpace(q.Get("kind")),
		Status: strings.TrimSpace(q.Get("status")),
	}
	f.Limit, _ = strconv.Atoi(q.Get("limit"))
	f.Offset, _ = strconv.Atoi(q.Get("offset"))
	return f
}

func formatHM(h, m int) string {
	return fmt.Sprintf("%02d:%02d", h, m)
}

// auditMail records a manual (non-policy) email attempt in the mail audit log. Failures are only logged.
func (s *Server) auditMail(spaceID, planID int64, kind string, actor model.User, msg mailer.Message, started time.Time, sendErr error) {
	l := model.MailLog{
		SpaceID:     spaceID,
		PlanID:      planID,
		Kind:        kind,
		Trigger:     model.MailTriggerManual,
		Status:      model.MailStatusSuccess,
		Subject:     msg.Subject,
		Recipients:  msg.To,
		DurationMs:  time.Since(started).Milliseconds(),
		TriggeredBy: actor.ID,
	}
	if sendErr != nil {
		l.Status = model.MailStatusFailed
		l.Error = sendErr.Error()
	}
	_, _ = s.store.InsertMailLog(l)
}
