package handler

import (
	"errors"
	"net/http"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleListIngredients(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	items, err := s.store.ListIngredients(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取原料库失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ingredients": items})
}

func (s *Server) handleCreateIngredient(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
		Kind string `json:"kind"`
		Unit string `json:"unit"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len([]rune(req.Name)) > 40 {
		writeError(w, http.StatusBadRequest, "原料名称不能为空且不超过 40 个字符")
		return
	}
	req.Unit = strings.TrimSpace(req.Unit)
	if len([]rune(req.Unit)) > 20 {
		writeError(w, http.StatusBadRequest, "单位名称不能超过 20 个字符")
		return
	}
	if req.Kind != model.KindSeasoning {
		req.Kind = model.KindIngredient
	}
	item, created, err := s.store.CreateIngredient(spaceID, req.Name, req.Kind, req.Unit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "新增原料失败")
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, map[string]any{
		"ingredient": item,
		"created":    created,
	})
}

func (s *Server) handleDeleteIngredient(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteIngredient(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "原料不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "删除原料失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
