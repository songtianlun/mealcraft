package handler

import (
	"errors"
	"math/rand"
	"net/http"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/service"
	"github.com/songtianlun/mealcraft/internal/store"
)

func (s *Server) handleListPlans(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	plans, err := s.store.ListPlans(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取菜谱规划列表失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"plans": plans})
}

func (s *Server) handleGetPlan(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	plan, checks, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取菜谱规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

func (s *Server) handleCreatePlan(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	var req struct {
		Title     string             `json:"title"`
		StartDate string             `json:"start_date"`
		Slots     []model.SlotConfig `json:"slots"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	slots := service.NormalizeSlots(req.Slots)
	if len(slots) == 0 {
		writeError(w, http.StatusBadRequest, "请至少选择一天的某一顿饭")
		return
	}

	dishes, err := s.store.ListDishes(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取菜品库失败")
		return
	}
	dishes = service.HomemadeDishes(dishes)
	if len(dishes) == 0 {
		writeError(w, http.StatusBadRequest, "当前空间还没有自己做的菜品，请先录入几道拿手菜或导入示例菜谱")
		return
	}

	rng := rand.New(rand.NewSource(time.Now().UnixNano()))
	generated := service.GeneratePlanItems(dishes, slots, rng)

	plan, err := s.store.CreatePlan(currentUser(r).ID, spaceID, req.Title, req.StartDate, slots, generated)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建菜谱规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, nil)
	writeJSON(w, http.StatusCreated, map[string]any{"plan": plan})
}

func (s *Server) handleUpdatePlan(w http.ResponseWriter, r *http.Request) {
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
		Title *string            `json:"title"`
		Slots []model.SlotConfig `json:"slots"`
		Items []model.PlanItem   `json:"items"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	// Verify all referenced dishes belong to this space.
	dishes, err := s.store.ListDishes(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "校验菜品失败")
		return
	}
	owned := make(map[int64]bool, len(dishes))
	for _, d := range dishes {
		owned[d.ID] = true
	}
	cleanItems := make([]model.PlanItem, 0, len(req.Items))
	for i, it := range req.Items {
		if !owned[it.DishID] {
			writeError(w, http.StatusBadRequest, "包含不存在或不属于当前空间的菜品")
			return
		}
		if it.DayOfWeek < 1 || it.DayOfWeek > 7 {
			continue
		}
		it.Position = i
		if it.Servings <= 0 {
			it.Servings = 1
		}
		cleanItems = append(cleanItems, it)
	}

	var normSlots []model.SlotConfig
	if req.Slots != nil {
		normSlots = service.NormalizeSlots(req.Slots)
	}

	if err := s.store.ReplacePlanItems(spaceID, id, req.Title, normSlots, cleanItems, false); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "更新菜谱规划失败")
		return
	}

	plan, checks, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取更新后的规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

func (s *Server) handleRegeneratePlan(w http.ResponseWriter, r *http.Request) {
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
		DayOfWeek int    `json:"day_of_week"`
		MealType  string `json:"meal_type"`
	}
	_ = decodeJSON(r, &req)

	plan, _, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "获取菜谱规划失败")
		return
	}

	dishes, err := s.store.ListDishes(spaceID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取菜品库失败")
		return
	}
	dishes = service.HomemadeDishes(dishes)
	if len(dishes) == 0 {
		writeError(w, http.StatusBadRequest, "当前空间没有自己做的菜品，无法生成菜谱")
		return
	}

	rng := rand.New(rand.NewSource(time.Now().UnixNano()))
	var nextItems []model.PlanItem

	if req.DayOfWeek >= 1 && req.DayOfWeek <= 7 && req.MealType != "" {
		dishCount := 0
		for _, it := range plan.Items {
			if it.DayOfWeek == req.DayOfWeek && it.MealType == req.MealType {
				dishCount++
			} else {
				nextItems = append(nextItems, it)
			}
		}
		if dishCount == 0 {
			for _, sl := range plan.Slots {
				if sl.DayOfWeek == req.DayOfWeek && sl.MealType == req.MealType {
					dishCount = sl.DishCount
					break
				}
			}
		}
		if dishCount == 0 {
			dishCount = 1
		}
		oldSlotDishIDs := make(map[int64]bool)
		for _, it := range plan.Items {
			if it.DayOfWeek == req.DayOfWeek && it.MealType == req.MealType {
				oldSlotDishIDs[it.DishID] = true
			}
		}
		freshPool := make([]model.Dish, 0, len(dishes))
		for _, d := range dishes {
			if !oldSlotDishIDs[d.ID] {
				freshPool = append(freshPool, d)
			}
		}
		pool := dishes
		if len(freshPool) >= dishCount {
			pool = freshPool
		}
		slotGenerated := service.GeneratePlanItems(pool, []model.SlotConfig{{
			DayOfWeek: req.DayOfWeek,
			MealType:  req.MealType,
			DishCount: dishCount,
		}}, rng)
		nextItems = append(nextItems, slotGenerated...)
	} else {
		nextItems = service.GeneratePlanItems(dishes, plan.Slots, rng)
	}

	if err := s.store.ReplacePlanItems(spaceID, id, nil, nil, nextItems, false); err != nil {
		writeError(w, http.StatusInternalServerError, "重新生成菜谱失败")
		return
	}

	updated, checks, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取规划失败")
		return
	}
	updated.Groceries = service.AggregateGroceries(updated.Items, checks)
	writeJSON(w, http.StatusOK, map[string]any{"plan": updated})
}

func (s *Server) handleConfirmPlan(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.ConfirmPlan(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "确认菜谱失败")
		return
	}
	plan, checks, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取菜谱规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

func (s *Server) handleReopenPlan(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.ReopenPlan(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "重新编辑菜谱失败")
		return
	}
	plan, checks, err := s.store.GetPlan(spaceID, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取菜谱规划失败")
		return
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

func (s *Server) handleToggleGroceryCheck(w http.ResponseWriter, r *http.Request) {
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
		Key     string `json:"key"`
		Checked bool   `json:"checked"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.Key) == "" {
		writeError(w, http.StatusBadRequest, "缺少食材 key")
		return
	}
	if err := s.store.SetGroceryCheck(spaceID, id, req.Key, req.Checked); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "更新采买状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeletePlan(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeletePlan(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "菜谱规划不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "删除菜谱规划失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
