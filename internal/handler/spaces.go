package handler

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleListSpaces(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	spaces, err := s.store.ListUserSpaces(u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取空间列表失败")
		return
	}
	currentID, err := s.store.ResolveCurrentSpaceID(u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "解析当前空间失败")
		return
	}
	pending, err := s.store.ListIncomingSpaceInvitations(u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取空间邀请失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"spaces":              spaces,
		"current_space_id":    currentID,
		"pending_invitations": pending,
	})
}

func (s *Server) handleSetCurrentSpace(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SpaceID int64 `json:"space_id"`
	}
	if err := decodeJSON(r, &req); err != nil || req.SpaceID <= 0 {
		writeError(w, http.StatusBadRequest, "请选择有效的空间")
		return
	}
	sp, err := s.store.SetCurrentSpace(currentUser(r).ID, req.SpaceID)
	if err != nil {
		if errors.Is(err, store.ErrForbidden) {
			writeError(w, http.StatusForbidden, "你不在该空间中，无法切换")
			return
		}
		writeError(w, http.StatusInternalServerError, "切换空间失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"current_space_id": sp.ID,
		"space":            sp,
	})
}

func (s *Server) handleCreateSpace(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Switch      bool   `json:"switch"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len([]rune(req.Name)) > 40 {
		writeError(w, http.StatusBadRequest, "空间名称不能为空且不超过 40 个字")
		return
	}
	sp, err := s.store.CreateCustomSpace(currentUser(r).ID, req.Name, req.Description, req.Switch)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建空间失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"space": sp})
}

func (s *Server) handleGetSpace(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	u := currentUser(r)
	sp, err := s.store.GetSpaceForUser(u.ID, spaceID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "空间不存在或无权访问")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取空间详情失败")
		return
	}
	members, err := s.store.ListSpaceMembers(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取成员列表失败")
		return
	}
	invitations, err := s.store.ListSpaceInvitations(u, spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取邀请记录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"space":       sp,
		"members":     members,
		"invitations": invitations,
	})
}

func (s *Server) handleUpdateSpace(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len([]rune(req.Name)) > 40 {
		writeError(w, http.StatusBadRequest, "空间名称不能为空且不超过 40 个字")
		return
	}
	sp, err := s.store.UpdateSpace(currentUser(r), spaceID, req.Name, req.Description)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "空间不存在")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "仅空间创建者可以修改空间信息")
		default:
			writeError(w, http.StatusInternalServerError, "更新空间失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"space": sp})
}

func (s *Server) handleDeleteSpace(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteSpace(currentUser(r), spaceID); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "空间不存在")
		case errors.Is(err, store.ErrDefaultSpaceProtected):
			writeError(w, http.StatusBadRequest, "全局家庭空间与个人默认空间不可删除")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "仅空间创建者可以删除该空间")
		default:
			writeError(w, http.StatusInternalServerError, "删除空间失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleSearchSpaceCandidates(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	users, err := s.store.SearchInviteCandidates(currentUser(r).ID, q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "查询用户失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleCreateSpaceInvitation(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req struct {
		Type          string `json:"type"` // "user" (default) | "link"
		Username      string `json:"username"`
		Role          string `json:"role"` // "editor" | "viewer"
		MaxUses       int    `json:"max_uses"`
		ExpiresInDays int    `json:"expires_in_days"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if req.Role != model.SpaceRoleEditor && req.Role != model.SpaceRoleViewer {
		writeError(w, http.StatusBadRequest, "权限角色只能选择「参与(editor)」或「旁观(viewer)」")
		return
	}

	var inv model.SpaceInvitation
	if req.Type == "link" {
		inv, err = s.store.CreateLinkSpaceInvitation(currentUser(r), spaceID, req.Role, req.MaxUses, req.ExpiresInDays)
	} else {
		if strings.TrimSpace(req.Username) == "" {
			writeError(w, http.StatusBadRequest, "请选择或填写被邀请人的用户名")
			return
		}
		inv, err = s.store.CreateDirectSpaceInvitation(currentUser(r), spaceID, req.Username, req.Role)
	}
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "空间或目标用户不存在")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "仅空间创建者可以邀请成员")
		case errors.Is(err, store.ErrAlreadyMember):
			writeError(w, http.StatusConflict, "该用户已在该空间中")
		case errors.Is(err, store.ErrConflict):
			writeError(w, http.StatusConflict, "已向该用户发送过待处理邀请")
		default:
			writeError(w, http.StatusInternalServerError, "创建邀请失败")
		}
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"invitation": inv})
}

func (s *Server) handleRevokeSpaceInvitation(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	invID, err := strconv.ParseInt(r.PathValue("invId"), 10, 64)
	if err != nil || invID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的邀请 ID")
		return
	}
	if err := s.store.RevokeSpaceInvitation(currentUser(r), spaceID, invID); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "邀请不存在")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "无权撤销该邀请")
		default:
			writeError(w, http.StatusInternalServerError, "撤销邀请失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAcceptSpaceInvitation(w http.ResponseWriter, r *http.Request) {
	invID, err := strconv.ParseInt(r.PathValue("invId"), 10, 64)
	if err != nil || invID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的邀请 ID")
		return
	}
	sp, err := s.store.RespondDirectSpaceInvitation(currentUser(r).ID, invID, true)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "邀请不存在")
		case errors.Is(err, store.ErrInviteInvalid):
			writeError(w, http.StatusBadRequest, "该邀请已处理或已失效")
		default:
			writeError(w, http.StatusInternalServerError, "接受邀请失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"space":            sp,
		"current_space_id": sp.ID,
	})
}

func (s *Server) handleDeclineSpaceInvitation(w http.ResponseWriter, r *http.Request) {
	invID, err := strconv.ParseInt(r.PathValue("invId"), 10, 64)
	if err != nil || invID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的邀请 ID")
		return
	}
	if _, err := s.store.RespondDirectSpaceInvitation(currentUser(r).ID, invID, false); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "邀请不存在")
		case errors.Is(err, store.ErrInviteInvalid):
			writeError(w, http.StatusBadRequest, "该邀请已处理或已失效")
		default:
			writeError(w, http.StatusInternalServerError, "拒绝邀请失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleJoinSpaceByCode(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code string `json:"code"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	sp, err := s.store.JoinSpaceByCode(currentUser(r).ID, req.Code)
	if err != nil {
		if errors.Is(err, store.ErrInviteInvalid) {
			writeError(w, http.StatusBadRequest, "空间邀请码无效、已过期或已达使用上限")
			return
		}
		writeError(w, http.StatusInternalServerError, "加入空间失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"space":            sp,
		"current_space_id": sp.ID,
	})
}

func (s *Server) handleUpdateSpaceMember(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	targetUserID, err := strconv.ParseInt(r.PathValue("userId"), 10, 64)
	if err != nil || targetUserID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的用户 ID")
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if err := s.store.UpdateSpaceMemberRole(currentUser(r), spaceID, targetUserID, req.Role); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "成员不存在")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "无权修改该成员权限")
		default:
			writeError(w, http.StatusInternalServerError, "更新成员权限失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRemoveSpaceMember(w http.ResponseWriter, r *http.Request) {
	spaceID, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	targetUserID, err := strconv.ParseInt(r.PathValue("userId"), 10, 64)
	if err != nil || targetUserID <= 0 {
		writeError(w, http.StatusBadRequest, "无效的用户 ID")
		return
	}
	if err := s.store.RemoveSpaceMember(currentUser(r), spaceID, targetUserID); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "成员不存在")
		case errors.Is(err, store.ErrDefaultSpaceProtected):
			writeError(w, http.StatusBadRequest, "默认空间或全局家庭空间不可退出/移出")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusForbidden, "无权执行该操作")
		default:
			writeError(w, http.StatusInternalServerError, "移出成员失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
