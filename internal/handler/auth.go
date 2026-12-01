package handler

import (
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/store"
)

var usernameRe = regexp.MustCompile(`^[a-zA-Z0-9._@-]{2,40}$`)

func (s *Server) handleAuthStatus(w http.ResponseWriter, _ *http.Request) {
	status, err := s.store.GetAuthStatus()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取系统状态失败")
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		Password    string `json:"password"`
		InviteCode  string `json:"invite_code"`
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

	user, err := s.store.RegisterUser(req.Username, req.DisplayName, hash, req.InviteCode)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrConflict):
			writeError(w, http.StatusConflict, "用户名已被占用")
		case errors.Is(err, store.ErrRegistrationOff):
			writeError(w, http.StatusForbidden, "管理员已关闭注册，请联系管理员添加账号")
		case errors.Is(err, store.ErrInviteRequired):
			writeError(w, http.StatusForbidden, "当前仅支持邀请注册，请填写邀请码")
		case errors.Is(err, store.ErrInviteInvalid):
			writeError(w, http.StatusBadRequest, "邀请码无效、已过期或已达使用上限")
		default:
			writeError(w, http.StatusInternalServerError, "注册失败")
		}
		return
	}

	token, err := s.auth.Sign(user.ID, user.Username, user.Role)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "签发会话令牌失败")
		return
	}
	s.setAuthCookie(w, token)
	writeJSON(w, http.StatusCreated, map[string]any{
		"user":  user,
		"token": token,
	})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	user, err := s.store.GetUserByUsername(req.Username)
	if err != nil || !auth.VerifyPassword(user.PasswordHash, req.Password) {
		writeError(w, http.StatusUnauthorized, "用户名或密码错误")
		return
	}
	if user.Disabled {
		writeError(w, http.StatusForbidden, "该账号已被管理员停用")
		return
	}

	token, err := s.auth.Sign(user.ID, user.Username, user.Role)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "签发会话令牌失败")
		return
	}
	s.setAuthCookie(w, token)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":  user,
		"token": token,
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, _ *http.Request) {
	s.clearAuthCookie(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"user": currentUser(r)})
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		OldPassword string `json:"old_password"`
		NewPassword string `json:"new_password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	u := currentUser(r)
	if !auth.VerifyPassword(u.PasswordHash, req.OldPassword) {
		writeError(w, http.StatusBadRequest, "原密码不正确")
		return
	}
	hash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.UpdatePassword(u.ID, hash); err != nil {
		writeError(w, http.StatusInternalServerError, "修改密码失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
