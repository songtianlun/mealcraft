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
	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/notify"
	"github.com/songtianlun/mealcraft/internal/s3client"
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
	sendMail     mailer.Sender
	uploadS3     s3client.Uploader
	testS3       s3client.Tester
	notifier     *notify.Service
	mux          *http.ServeMux
}

// NewServer constructs the HTTP handler with all API and static routes registered.
func NewServer(st *store.Store, authMgr *auth.Manager, secureCookie bool, version string) *Server {
	s := &Server{
		store:        st,
		auth:         authMgr,
		secureCookie: secureCookie,
		version:      version,
		sendMail:     mailer.Send,
		uploadS3:     s3client.PutObject,
		testS3:       s3client.TestConnection,
		mux:          http.NewServeMux(),
	}
	// The notifier always dispatches through s.sendMail so SetMailSender overrides apply to scheduled mail too.
	s.notifier = notify.New(st, func(cfg model.SMTPConfig, msg mailer.Message) error {
		return s.sendMail(cfg, msg)
	})
	s.registerRoutes()
	return s
}

// SetMailSender overrides the outbound mail sender (primarily for testing).
func (s *Server) SetMailSender(fn mailer.Sender) {
	if fn != nil {
		s.sendMail = fn
	}
}

// Notifier exposes the scheduled mail service (start it with Notifier().Start).
func (s *Server) Notifier() *notify.Service {
	return s.notifier
}

// SetS3Handlers overrides the S3 upload and test functions (primarily for testing).
func (s *Server) SetS3Handlers(uploader s3client.Uploader, tester s3client.Tester) {
	if uploader != nil {
		s.uploadS3 = uploader
	}
	if tester != nil {
		s.testS3 = tester
	}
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

	// Family & spaces endpoints
	s.mux.HandleFunc("GET /api/spaces", s.requireAuth(s.handleListSpaces))
	s.mux.HandleFunc("PUT /api/spaces/current", s.requireAuth(s.handleSetCurrentSpace))
	s.mux.HandleFunc("POST /api/spaces", s.requireAuth(s.handleCreateSpace))
	s.mux.HandleFunc("GET /api/spaces/candidates", s.requireAuth(s.handleSearchSpaceCandidates))
	s.mux.HandleFunc("POST /api/spaces/join", s.requireAuth(s.handleJoinSpaceByCode))
	s.mux.HandleFunc("POST /api/spaces/invitations/{invId}/accept", s.requireAuth(s.handleAcceptSpaceInvitation))
	s.mux.HandleFunc("POST /api/spaces/invitations/{invId}/decline", s.requireAuth(s.handleDeclineSpaceInvitation))
	s.mux.HandleFunc("GET /api/spaces/{id}", s.requireAuth(s.handleGetSpace))
	s.mux.HandleFunc("PUT /api/spaces/{id}", s.requireAuth(s.handleUpdateSpace))
	s.mux.HandleFunc("DELETE /api/spaces/{id}", s.requireAuth(s.handleDeleteSpace))
	s.mux.HandleFunc("POST /api/spaces/{id}/invitations", s.requireAuth(s.handleCreateSpaceInvitation))
	s.mux.HandleFunc("DELETE /api/spaces/{id}/invitations/{invId}", s.requireAuth(s.handleRevokeSpaceInvitation))
	s.mux.HandleFunc("PATCH /api/spaces/{id}/members/{userId}", s.requireAuth(s.handleUpdateSpaceMember))
	s.mux.HandleFunc("DELETE /api/spaces/{id}/members/{userId}", s.requireAuth(s.handleRemoveSpaceMember))

	// Admin endpoints
	s.mux.HandleFunc("GET /api/admin/settings", s.requireAdmin(s.handleAdminGetSettings))
	s.mux.HandleFunc("PUT /api/admin/settings", s.requireAdmin(s.handleAdminUpdateSettings))
	s.mux.HandleFunc("GET /api/admin/users", s.requireAdmin(s.handleAdminListUsers))
	s.mux.HandleFunc("POST /api/admin/users", s.requireAdmin(s.handleAdminCreateUser))
	s.mux.HandleFunc("PATCH /api/admin/users/{id}", s.requireAdmin(s.handleAdminUpdateUser))
	s.mux.HandleFunc("DELETE /api/admin/users/{id}", s.requireAdmin(s.handleAdminDeleteUser))
	s.mux.HandleFunc("GET /api/admin/invites", s.requireAdmin(s.handleAdminListInvites))
	s.mux.HandleFunc("POST /api/admin/invites", s.requireAdmin(s.handleAdminCreateInvite))
	s.mux.HandleFunc("POST /api/admin/invites/send", s.requireAdmin(s.handleAdminSendInviteEmail))
	s.mux.HandleFunc("POST /api/admin/invites/{id}/revoke", s.requireAdmin(s.handleAdminRevokeInvite))
	s.mux.HandleFunc("DELETE /api/admin/invites/{id}", s.requireAdmin(s.handleAdminDeleteInvite))

	// Mail & SMTP endpoints
	s.mux.HandleFunc("GET /api/mail/status", s.requireAuth(s.handleMailStatus))
	s.mux.HandleFunc("GET /api/admin/smtp", s.requireAdmin(s.handleAdminGetSMTP))
	s.mux.HandleFunc("PUT /api/admin/smtp", s.requireAdmin(s.handleAdminUpdateSMTP))
	s.mux.HandleFunc("POST /api/admin/smtp/test", s.requireAdmin(s.handleAdminTestSMTP))
	s.mux.HandleFunc("GET /api/admin/mail-logs", s.requireAdmin(s.handleAdminListMailLogs))

	// Scheduled mail policies & per-space mail audit log (scoped to active space)
	s.mux.HandleFunc("PUT /api/auth/email", s.requireAuth(s.handleUpdateMyEmail))
	s.mux.HandleFunc("GET /api/mail-policies", s.requireAuth(s.handleListMailPolicies))
	s.mux.HandleFunc("PUT /api/mail-policies/{id}", s.requireAuth(s.handleUpdateMailPolicy))
	s.mux.HandleFunc("POST /api/mail-policies/{id}/run", s.requireAuth(s.handleRunMailPolicy))
	s.mux.HandleFunc("GET /api/mail-logs", s.requireAuth(s.handleListMailLogs))

	// S3 & image upload endpoints
	s.mux.HandleFunc("GET /api/uploads/status", s.requireAuth(s.handleUploadStatus))
	s.mux.HandleFunc("POST /api/uploads/image", s.requireAuth(s.handleUploadImage))
	s.mux.HandleFunc("GET /api/admin/s3", s.requireAdmin(s.handleAdminGetS3))
	s.mux.HandleFunc("PUT /api/admin/s3", s.requireAdmin(s.handleAdminUpdateS3))
	s.mux.HandleFunc("POST /api/admin/s3/test", s.requireAdmin(s.handleAdminTestS3))

	// Daily meal log endpoints (scoped to active space)
	s.mux.HandleFunc("GET /api/meal-logs", s.requireAuth(s.handleListMealLogs))
	s.mux.HandleFunc("GET /api/meal-logs/stats", s.requireAuth(s.handleMealStats))
	s.mux.HandleFunc("POST /api/meal-logs", s.requireAuth(s.handleCreateMealLog))
	s.mux.HandleFunc("PUT /api/meal-logs/{id}", s.requireAuth(s.handleUpdateMealLog))
	s.mux.HandleFunc("PUT /api/meal-logs/{id}/dishes", s.requireAuth(s.handleSetMealLogDishes))
	s.mux.HandleFunc("DELETE /api/meal-logs/{id}", s.requireAuth(s.handleDeleteMealLog))

	// Units endpoints (scoped to active space + built-in global units)
	s.mux.HandleFunc("GET /api/units", s.requireAuth(s.handleListUnits))
	s.mux.HandleFunc("POST /api/units", s.requireAuth(s.handleCreateUnit))
	s.mux.HandleFunc("DELETE /api/units/{id}", s.requireAuth(s.handleDeleteUnit))

	// Ingredients catalog endpoints (scoped to active space)
	s.mux.HandleFunc("GET /api/ingredients", s.requireAuth(s.handleListIngredients))
	s.mux.HandleFunc("POST /api/ingredients", s.requireAuth(s.handleCreateIngredient))
	s.mux.HandleFunc("DELETE /api/ingredients/{id}", s.requireAuth(s.handleDeleteIngredient))

	// Dish catalog endpoints (scoped to active space)
	s.mux.HandleFunc("GET /api/dishes", s.requireAuth(s.handleListDishes))
	s.mux.HandleFunc("POST /api/dishes", s.requireAuth(s.handleCreateDish))
	s.mux.HandleFunc("POST /api/dishes/seed-samples", s.requireAuth(s.handleSeedSamples))
	s.mux.HandleFunc("GET /api/dishes/ingredients/suggestions", s.requireAuth(s.handleIngredientSuggestions))
	s.mux.HandleFunc("GET /api/dishes/{id}", s.requireAuth(s.handleGetDish))
	s.mux.HandleFunc("PUT /api/dishes/{id}", s.requireAuth(s.handleUpdateDish))
	s.mux.HandleFunc("DELETE /api/dishes/{id}", s.requireAuth(s.handleDeleteDish))

	// Meal planner endpoints (scoped to active space)
	s.mux.HandleFunc("GET /api/plans", s.requireAuth(s.handleListPlans))
	s.mux.HandleFunc("POST /api/plans", s.requireAuth(s.handleCreatePlan))
	s.mux.HandleFunc("GET /api/plans/{id}", s.requireAuth(s.handleGetPlan))
	s.mux.HandleFunc("PUT /api/plans/{id}", s.requireAuth(s.handleUpdatePlan))
	s.mux.HandleFunc("POST /api/plans/{id}/regenerate", s.requireAuth(s.handleRegeneratePlan))
	s.mux.HandleFunc("POST /api/plans/{id}/confirm", s.requireAuth(s.handleConfirmPlan))
	s.mux.HandleFunc("POST /api/plans/{id}/reopen", s.requireAuth(s.handleReopenPlan))
	s.mux.HandleFunc("PUT /api/plans/{id}/groceries/check", s.requireAuth(s.handleToggleGroceryCheck))
	s.mux.HandleFunc("POST /api/plans/{id}/share-email", s.requireAuth(s.handleSharePlanEmail))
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

// resolveSpace determines the active space for a dish/plan request (from X-Space-Id / ?space_id=
// or the user's server-remembered last_space_id) and enforces membership + optional write permission.
func (s *Server) resolveSpace(w http.ResponseWriter, r *http.Request, requireWrite bool) (int64, bool) {
	u := currentUser(r)
	var spaceID int64

	raw := strings.TrimSpace(r.Header.Get("X-Space-Id"))
	if raw == "" {
		raw = strings.TrimSpace(r.URL.Query().Get("space_id"))
	}
	if raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			writeError(w, http.StatusBadRequest, "无效的空间 ID")
			return 0, false
		}
		spaceID = id
	} else {
		id, err := s.store.ResolveCurrentSpaceID(u.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "无法解析当前空间")
			return 0, false
		}
		spaceID = id
	}

	role, err := s.store.GetUserSpaceRole(u.ID, spaceID)
	if err != nil {
		if errors.Is(err, store.ErrForbidden) {
			writeError(w, http.StatusForbidden, "你无权访问该空间")
			return 0, false
		}
		writeError(w, http.StatusInternalServerError, "校验空间权限失败")
		return 0, false
	}

	if requireWrite && !model.CanEditSpace(role) {
		writeError(w, http.StatusForbidden, "你在当前空间为旁观（只读）权限，无法修改菜品或菜单")
		return 0, false
	}

	return spaceID, true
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
