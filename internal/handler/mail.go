package handler

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/service"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleMailStatus(w http.ResponseWriter, _ *http.Request) {
	cfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取邮件服务状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": mailer.IsReady(cfg),
	})
}

func (s *Server) handleAdminGetSMTP(w http.ResponseWriter, _ *http.Request) {
	cfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取 SMTP 配置失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"smtp": store.SMTPView(cfg),
	})
}

func (s *Server) handleAdminUpdateSMTP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled       bool   `json:"enabled"`
		Host          string `json:"host"`
		Port          int    `json:"port"`
		Encryption    string `json:"encryption"`
		Username      string `json:"username"`
		Password      string `json:"password"`
		ClearPassword bool   `json:"clear_password"`
		FromEmail     string `json:"from_email"`
		FromName      string `json:"from_name"`
		SiteURL       string `json:"site_url"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	if req.Enabled {
		if strings.TrimSpace(req.Host) == "" {
			writeError(w, http.StatusBadRequest, "启用邮件服务时必须填写 SMTP 服务器地址")
			return
		}
		if req.Port <= 0 || req.Port > 65535 {
			writeError(w, http.StatusBadRequest, "SMTP 端口需在 1-65535 之间")
			return
		}
		if strings.TrimSpace(req.FromEmail) == "" && !strings.Contains(req.Username, "@") {
			writeError(w, http.StatusBadRequest, "请填写发件人邮箱地址")
			return
		}
	}

	saved, err := s.store.UpdateSMTPConfig(model.SMTPConfig{
		Enabled:    req.Enabled,
		Host:       req.Host,
		Port:       req.Port,
		Encryption: req.Encryption,
		Username:   req.Username,
		Password:   req.Password,
		FromEmail:  req.FromEmail,
		FromName:   req.FromName,
		SiteURL:    req.SiteURL,
	}, req.ClearPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存 SMTP 配置失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"smtp": store.SMTPView(saved),
	})
}

func (s *Server) handleAdminTestSMTP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		To   string            `json:"to"`
		SMTP *model.SMTPConfig `json:"smtp,omitempty"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	recipients, err := mailer.ParseEmails([]string{req.To}, 1)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	savedCfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 SMTP 配置失败")
		return
	}

	effectiveCfg := savedCfg
	if req.SMTP != nil && strings.TrimSpace(req.SMTP.Host) != "" {
		effectiveCfg = *req.SMTP
		if effectiveCfg.Password == "" {
			effectiveCfg.Password = savedCfg.Password
		}
		if effectiveCfg.FromName == "" {
			effectiveCfg.FromName = "MealCraft"
		}
	}

	if !mailer.IsConfigured(effectiveCfg) {
		writeError(w, http.StatusBadRequest, "请先填写完整的 SMTP 服务器地址、端口和发件人邮箱")
		return
	}

	siteURL := resolveSiteURL(r, effectiveCfg)
	msg := mailer.BuildTestEmail(recipients[0], siteURL)
	started := time.Now()
	err = s.sendMail(effectiveCfg, msg)
	s.auditMail(0, 0, model.MailKindTest, currentUser(r), msg, started, err)
	if err != nil {
		writeError(w, http.StatusBadRequest, "测试邮件发送失败："+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true,
		"to": recipients[0],
	})
}

func (s *Server) handleAdminSendInviteEmail(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email         string `json:"email"`
		Note          string `json:"note"`
		ExpiresInDays int    `json:"expires_in_days"`
		InviteID      int64  `json:"invite_id"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	recipients, err := mailer.ParseEmails([]string{req.Email}, 1)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	targetEmail := recipients[0]

	smtpCfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 SMTP 配置失败")
		return
	}
	if !mailer.IsReady(smtpCfg) {
		writeError(w, http.StatusBadRequest, "请先在系统管理中配置并启用 SMTP 邮件服务")
		return
	}

	settings, err := s.store.GetSettings()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取注册策略失败")
		return
	}
	if !settings.AllowRegistration && !settings.AllowInviteRegistration {
		writeError(w, http.StatusBadRequest, "当前已关闭邀请注册，请先开启「允许邀请码注册」后再发送邀请邮件")
		return
	}

	var inv model.InviteCode
	createdFresh := false

	if req.InviteID > 0 {
		invites, err := s.store.ListInvites()
		if err != nil {
			writeError(w, http.StatusInternalServerError, "读取邀请码失败")
			return
		}
		found := false
		for _, item := range invites {
			if item.ID == req.InviteID {
				inv = item
				found = true
				break
			}
		}
		if !found {
			writeError(w, http.StatusNotFound, "指定的邀请码不存在")
			return
		}
		if inv.Revoked || (inv.MaxUses > 0 && inv.UsedCount >= inv.MaxUses) || (inv.ExpiresAt != nil && time.Now().UTC().After(*inv.ExpiresAt)) {
			writeError(w, http.StatusBadRequest, "该邀请码已失效，请生成新的邀请码")
			return
		}
	} else {
		note := strings.TrimSpace(req.Note)
		if note == "" {
			note = "专属邀请：" + targetEmail
		}
		days := req.ExpiresInDays
		if days < 0 {
			days = 7
		}
		if days == 0 && req.ExpiresInDays == 0 {
			days = 7
		}
		created, err := s.store.CreateInvite(currentUser(r).ID, note, 1, days)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "生成专属邀请码失败")
			return
		}
		inv = created
		createdFresh = true
	}

	actor := currentUser(r)
	inviterName := strings.TrimSpace(actor.DisplayName)
	if inviterName == "" {
		inviterName = actor.Username
	}
	siteURL := resolveSiteURL(r, smtpCfg)
	msg := mailer.BuildInviteEmail(targetEmail, inviterName, inv, siteURL)

	started := time.Now()
	sendErr := s.sendMail(smtpCfg, msg)
	s.auditMail(0, 0, model.MailKindInvite, actor, msg, started, sendErr)
	if err := sendErr; err != nil {
		if createdFresh {
			_ = s.store.DeleteInvite(inv.ID)
		}
		writeError(w, http.StatusBadRequest, "发送邀请邮件失败："+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":     true,
		"email":  targetEmail,
		"invite": inv,
	})
}

func (s *Server) handleSharePlanEmail(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	planID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	var req struct {
		Email             string   `json:"email"`
		Emails            []string `json:"emails"`
		Note              string   `json:"note"`
		IncludeGroceries  *bool    `json:"include_groceries"`
		IncludeSeasonings *bool    `json:"include_seasonings"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	rawRecipients := append([]string{}, req.Emails...)
	if strings.TrimSpace(req.Email) != "" {
		rawRecipients = append(rawRecipients, req.Email)
	}
	recipients, err := mailer.ParseEmails(rawRecipients, 10)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	smtpCfg, err := s.store.GetSMTPConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 SMTP 配置失败")
		return
	}
	if !mailer.IsReady(smtpCfg) {
		writeError(w, http.StatusBadRequest, "管理员尚未配置或启用邮件服务（SMTP），请先在系统管理中完成配置")
		return
	}

	plan, checks, err := s.store.GetPlan(spaceID, planID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取菜谱规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)

	actor := currentUser(r)
	spaceName := ""
	if sp, err := s.store.GetSpaceForUser(actor.ID, spaceID); err == nil {
		spaceName = sp.Name
	}

	senderName := strings.TrimSpace(actor.DisplayName)
	if senderName == "" {
		senderName = actor.Username
	}
	includeGroceries := true
	if req.IncludeGroceries != nil {
		includeGroceries = *req.IncludeGroceries
	}
	includeSeasonings := true
	if req.IncludeSeasonings != nil {
		includeSeasonings = *req.IncludeSeasonings
	}

	siteURL := resolveSiteURL(r, smtpCfg)
	msg := mailer.BuildPlanShareEmail(plan, mailer.PlanEmailOptions{
		Recipients:        recipients,
		SenderName:        senderName,
		SpaceName:         spaceName,
		SiteURL:           siteURL,
		Note:              strings.TrimSpace(req.Note),
		IncludeGroceries:  includeGroceries,
		IncludeSeasonings: includeSeasonings,
	})

	started := time.Now()
	sendErr := s.sendMail(smtpCfg, msg)
	s.auditMail(spaceID, plan.ID, model.MailKindPlanShare, actor, msg, started, sendErr)
	if err := sendErr; err != nil {
		writeError(w, http.StatusBadRequest, "发送菜谱邮件失败："+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"sent_count": len(recipients),
		"recipients": recipients,
	})
}

func resolveSiteURL(r *http.Request, cfg model.SMTPConfig) string {
	if strings.TrimSpace(cfg.SiteURL) != "" {
		return strings.TrimRight(strings.TrimSpace(cfg.SiteURL), "/")
	}
	proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto"))
	if proto == "" {
		if r.TLS != nil {
			proto = "https"
		} else {
			proto = "http"
		}
	}
	if idx := strings.Index(proto, ","); idx > 0 {
		proto = strings.TrimSpace(proto[:idx])
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" {
		return ""
	}
	return fmt.Sprintf("%s://%s", proto, host)
}
