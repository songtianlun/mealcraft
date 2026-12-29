package handler

import (
	"errors"
	"net/http"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleListDishes(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	dishes, err := s.store.ListDishes(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取菜品库失败")
		return
	}
	eaten, err := s.store.DishEatenStats(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "统计菜品食用次数失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dishes": dishes, "eaten": eaten})
}

// handleGetDish returns a dish together with every meal log it was eaten in, newest first.
func (s *Server) handleGetDish(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	dish, err := s.store.GetDish(spaceID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜品不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "读取菜品失败")
		return
	}
	logs, err := s.store.ListMealLogsByDish(spaceID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取食用记录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dish": dish, "logs": logs})
}

func (s *Server) handleCreateDish(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	var req model.Dish
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "请填写菜品名称")
		return
	}
	if !validDishSource(req.Source) {
		writeError(w, http.StatusBadRequest, "菜品来源无效")
		return
	}
	dish, err := s.store.CreateDish(currentUser(r).ID, spaceID, req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存菜品失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"dish": dish})
}

func (s *Server) handleUpdateDish(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req model.Dish
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "请填写菜品名称")
		return
	}
	if !validDishSource(req.Source) {
		writeError(w, http.StatusBadRequest, "菜品来源无效")
		return
	}
	dish, err := s.store.UpdateDish(spaceID, id, req)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜品不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "更新菜品失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dish": dish})
}

// validDishSource accepts an empty source: it defaults on create and is left unchanged on update.
func validDishSource(source string) bool {
	return source == "" || source == model.DishSourceHomemade || source == model.DishSourceTakeout
}

func (s *Server) handleDeleteDish(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteDish(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜品不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "删除菜品失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleIngredientSuggestions(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	suggestions, err := s.store.ListIngredientSuggestions(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取食材联想失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"suggestions": suggestions})
}

func (s *Server) handleSeedSamples(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	created, err := s.store.SeedSampleDishes(currentUser(r).ID, spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "导入示例菜谱失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"added":  len(created),
		"dishes": created,
	})
}
