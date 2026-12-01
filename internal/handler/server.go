package handler

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/static"
	"github.com/songtianlun/mealcraft/internal/store"
)

type ctxKey int

const userCtxKey ctxKey = 1

// Server wires HTTP routes to the SQLite store and JWT auth manager.
type Server struct {
	store        *store.Store
	auth         *auth.Manager
	secureCookie bool
	version      string
	mux          *http.ServeMux
}

// NewServer constructs the HTTP handler with all API and static routes registered.
func NewServer(st *store.Store, authMgr *auth.Manager, secureCookie bool, version string) *Server {
	s := &Server{
		store:        st,
		auth:         authMgr,
		secureCookie: secureCookie,
		version:      version,
		mux:          http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

// ServeHTTP satisfies http.Handler.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public endpoints
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/auth/status", s.handleAuthStatus)
	s.mux.HandleFunc("POST /api/auth/register", s.handleRegister)
	s.mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	s.mux.HandleFunc("POST /api/auth/logout", s.handleLogout)

	// Authenticated user endpoints
	s.mux.HandleFunc("GET /api/auth/me", s.requireAuth(s.handleMe))
	s.mux.HandleFunc("PUT /api/auth/password", s.requireAuth(s.handleChangePassword))

	// Admin endpoints
	s.mux.HandleFunc("GET /api/admin/settings", s.requireAdmin(s.handleAdminGetSettings))
	s.mux.HandleFunc("PUT /api/admin/settings", s.requireAdmin(s.handleAdminUpdateSettings))
	s.mux.HandleFunc("GET /api/admin/users", s.requireAdmin(s.handleAdminListUsers))
	s.mux.HandleFunc("POST /api/admin/users", s.requireAdmin(s.handleAdminCreateUser))
	s.mux.HandleFunc("PATCH /api/admin/users/{id}", s.requireAdmin(s.handleAdminUpdateUser))
	s.mux.HandleFunc("DELETE /api/admin/users/{id}", s.requireAdmin(s.handleAdminDeleteUser))
	s.mux.HandleFunc("GET /api/admin/invites", s.requireAdmin(s.handleAdminListInvites))
	s.mux.HandleFunc("POST /api/admin/invites", s.requireAdmin(s.handleAdminCreateInvite))
	s.mux.HandleFunc("POST /api/admin/invites/{id}/revoke", s.requireAdmin(s.handleAdminRevokeInvite))
	s.mux.HandleFunc("DELETE /api/admin/invites/{id}", s.requireAdmin(s.handleAdminDeleteInvite))

	// Dish catalog endpoints
	s.mux.HandleFunc("GET /api/dishes", s.requireAuth(s.handleListDishes))
	s.mux.HandleFunc("POST /api/dishes", s.requireAuth(s.handleCreateDish))
	s.mux.HandleFunc("POST /api/dishes/seed-samples", s.requireAuth(s.handleSeedSamples))
	s.mux.HandleFunc("GET /api/dishes/ingredients/suggestions", s.requireAuth(s.handleIngredientSuggestions))
	s.mux.HandleFunc("GET /api/dishes/{id}", s.requireAuth(s.handleGetDish))
	s.mux.HandleFunc("PUT /api/dishes/{id}", s.requireAuth(s.handleUpdateDish))
	s.mux.HandleFunc("DELETE /api/dishes/{id}", s.requireAuth(s.handleDeleteDish))

	// Meal planner endpoints
	s.mux.HandleFunc("GET /api/plans", s.requireAuth(s.handleListPlans))
	s.mux.HandleFunc("POST /api/plans", s.requireAuth(s.handleCreatePlan))
	s.mux.HandleFunc("GET /api/plans/{id}", s.requireAuth(s.handleGetPlan))
	s.mux.HandleFunc("PUT /api/plans/{id}", s.requireAuth(s.handleUpdatePlan))
	s.mux.HandleFunc("POST /api/plans/{id}/regenerate", s.requireAuth(s.handleRegeneratePlan))
	s.mux.HandleFunc("POST /api/plans/{id}/confirm", s.requireAuth(s.handleConfirmPlan))
	s.mux.HandleFunc("POST /api/plans/{id}/reopen", s.requireAuth(s.handleReopenPlan))
	s.mux.HandleFunc("PUT /api/plans/{id}/groceries/check", s.requireAuth(s.handleToggleGroceryCheck))
	s.mux.HandleFunc("DELETE /api/plans/{id}", s.requireAuth(s.handleDeletePlan))

	// Embedded SPA static files fallback
	s.mux.Handle("/", static.SPAHandler())
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"version": s.version,
	})
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tokenStr := extractToken(r)
		if tokenStr == "" {
			writeError(w, http.StatusUnauthorized, "请先登录")
			return
		}
		claims, err := s.auth.Parse(tokenStr)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "登录状态已过期，请重新登录")
			return
		}
		user, err := s.store.GetUserByID(claims.UserID)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "账号不存在，请重新登录")
			return
		}
		if user.Disabled {
			writeError(w, http.StatusForbidden, "该账号已被管理员停用")
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey, user)
		next(w, r.WithContext(ctx))
	}
}

func (s *Server) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		user := currentUser(r)
		if user.Role != model.RoleAdmin {
			writeError(w, http.StatusForbidden, "需要管理员权限")
			return
		}
		next(w, r)
	})
}

func currentUser(r *http.Request) model.User {
	u, _ := r.Context().Value(userCtxKey).(model.User)
	return u
}

func extractToken(r *http.Request) string {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	if c, err := r.Cookie(auth.CookieName); err == nil {
		return strings.TrimSpace(c.Value)
	}
	return ""
}

func (s *Server) setAuthCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     auth.CookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookie,
		MaxAge:   int(auth.TokenTTL.Seconds()),
	})
}

func (s *Server) clearAuthCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     auth.CookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookie,
		MaxAge:   -1,
	})
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, 2<<20) // 2 MiB max request body
	dec := json.NewDecoder(lim)
	if err := dec.Decode(dst); err != nil {
		return err
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func parsePathID(r *http.Request) (int64, error) {
	raw := r.PathValue("id")
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return 0, errors.New("无效的 ID")
	}
	return id, nil
}
