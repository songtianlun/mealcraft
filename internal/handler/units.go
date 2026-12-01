package handler

import (
	"errors"
	"net/http"
	"strings"

	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleListUnits(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	units, err := s.store.ListUnits(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取单位列表失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"units": units})
}

func (s *Server) handleCreateUnit(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len([]rune(req.Name)) > 20 {
		writeError(w, http.StatusBadRequest, "单位名称不能为空且不超过 20 个字符")
		return
	}
	unit, created, err := s.store.CreateUnit(spaceID, req.Name)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "新增单位失败")
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, map[string]any{
		"unit":    unit,
		"created": created,
	})
}

func (s *Server) handleDeleteUnit(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteUnit(spaceID, id); err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			writeError(w, http.StatusNotFound, "单位不存在")
		case errors.Is(err, store.ErrForbidden):
			writeError(w, http.StatusBadRequest, "内置常用单位不可删除")
		default:
			writeError(w, http.StatusInternalServerError, "删除单位失败")
		}
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
