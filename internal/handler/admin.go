package handler

import (
	"errors"
	"net/http"
	"strings"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleAdminGetSettings(w http.ResponseWriter, _ *http.Request) {
	settings, err := s.store.GetSettings()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取设置失败")
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleAdminUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req model.SystemSettings
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	updated, err := s.store.UpdateSettings(req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存设置失败")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleAdminListUsers(w http.ResponseWriter, _ *http.Request) {
	users, err := s.store.ListUsers()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取用户列表失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleAdminCreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		Password    string `json:"password"`
		Role        string `json:"role"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if !usernameRe.MatchString(req.Username) {
		writeError(w, http.StatusBadRequest, "用户名需为 2-40 位字母、数字或 . _ @ -")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	user, err := s.store.CreateUserAdmin(req.Username, req.DisplayName, hash, req.Role)
	if err != nil {
		if errors.Is(err, store.ErrConflict) {
			writeError(w, http.StatusConflict, "用户名已存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "创建用户失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"user": user})
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	targetID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req struct {
		DisplayName *string `json:"display_name"`
		Role        *string `json:"role"`
		Disabled    *bool   `json:"disabled"`
		Password    *string `json:"password"`
		Email       *string `json:"email"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	var passwordHash *string
	if req.Password != nil && *req.Password != "" {
		h, err := auth.HashPassword(*req.Password)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		passwordHash = &h
	}

	if req.Email != nil && strings.TrimSpace(*req.Email) != "" {
		parsed, err := mailer.ParseEmails([]string{*req.Email}, 1)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		req.Email = &parsed[0]
	}

	user, err := s.store.UpdateUserAdmin(targetID, req.DisplayName, req.Role, req.Disabled, passwordHash, req.Email)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "用户不存在")
		case errors.Is(err, store.ErrLastAdmin):
			writeError(w, http.StatusBadRequest, "无法停用或取消最后一个管理员权限")
		default:
			writeError(w, http.StatusInternalServerError, "更新用户失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	targetID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	actor := currentUser(r)
	if err := s.store.DeleteUserAdmin(actor.ID, targetID); err != nil {
		switch {
		case errors.Is(err, store.ErrCannotDeleteSelf):
			writeError(w, http.StatusBadRequest, "不能删除当前登录的管理员账号")
		case errors.Is(err, store.ErrLastAdmin):
			writeError(w, http.StatusBadRequest, "不能删除最后一个管理员账号")
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "用户不存在")
		default:
			writeError(w, http.StatusInternalServerError, "删除用户失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAdminListInvites(w http.ResponseWriter, _ *http.Request) {
	invites, err := s.store.ListInvites()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取邀请码列表失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invites": invites})
}

func (s *Server) handleAdminCreateInvite(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Note          string `json:"note"`
		MaxUses       int    `json:"max_uses"`
		ExpiresInDays int    `json:"expires_in_days"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	inv, err := s.store.CreateInvite(currentUser(r).ID, req.Note, req.MaxUses, req.ExpiresInDays)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "生成邀请码失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"invite": inv})
}

func (s *Server) handleAdminRevokeInvite(w http.ResponseWriter, r *http.Request) {
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.RevokeInvite(id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "邀请码不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "吊销邀请码失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAdminDeleteInvite(w http.ResponseWriter, r *http.Request) {
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteInvite(id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "邀请码不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "删除邀请码失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
