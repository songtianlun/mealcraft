package handler

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/store"
)

var dateYYYYMMDDRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func (s *Server) handleListMealLogs(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}

	dateParam := strings.TrimSpace(r.URL.Query().Get("date"))
	fromParam := strings.TrimSpace(r.URL.Query().Get("from"))
	toParam := strings.TrimSpace(r.URL.Query().Get("to"))
	countFrom := strings.TrimSpace(r.URL.Query().Get("count_from"))
	countTo := strings.TrimSpace(r.URL.Query().Get("count_to"))

	var (
		logs []model.MealLog
		err  error
	)
	if dateParam != "" {
		if !dateYYYYMMDDRe.MatchString(dateParam) {
			writeError(w, http.StatusBadRequest, "日期格式需为 YYYY-MM-DD")
			return
		}
		logs, err = s.store.ListMealLogs(spaceID, dateParam, dateParam)
	} else {
		logs, err = s.store.ListMealLogs(spaceID, fromParam, toParam)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取餐饮记录失败")
		return
	}

	resp := map[string]any{"logs": logs}
	if countFrom != "" && countTo != "" && dateYYYYMMDDRe.MatchString(countFrom) && dateYYYYMMDDRe.MatchString(countTo) {
		if counts, err := s.store.CountMealLogsByDate(spaceID, countFrom, countTo); err == nil {
			resp["counts"] = counts
		}
	}
	if r.URL.Query().Get("with_earliest") == "1" {
		if earliest, err := s.store.EarliestMealLogDate(spaceID); err == nil {
			resp["earliest"] = earliest
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleCreateMealLog(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	var req model.MealLog
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.LogDate) == "" {
		req.LogDate = time.Now().Format("2006-01-02")
	}
	if !dateYYYYMMDDRe.MatchString(strings.TrimSpace(req.LogDate)) {
		writeError(w, http.StatusBadRequest, "日期格式需为 YYYY-MM-DD")
		return
	}
	if strings.TrimSpace(req.Title) == "" && len(req.Images) == 0 && strings.TrimSpace(req.Notes) == "" {
		writeError(w, http.StatusBadRequest, "请填写吃了什么或上传餐食照片")
		return
	}

	dinerIDs, err := s.sanitizeDiners(spaceID, req.DinerIDs, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "校验用餐成员失败")
		return
	}
	req.DinerIDs = dinerIDs

	created, err := s.store.CreateMealLog(currentUser(r).ID, spaceID, req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存餐饮记录失败")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"log": created})
}

func (s *Server) handleUpdateMealLog(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req model.MealLog
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.LogDate) != "" && !dateYYYYMMDDRe.MatchString(strings.TrimSpace(req.LogDate)) {
		writeError(w, http.StatusBadRequest, "日期格式需为 YYYY-MM-DD")
		return
	}
	if strings.TrimSpace(req.Title) == "" && len(req.Images) == 0 && strings.TrimSpace(req.Notes) == "" {
		writeError(w, http.StatusBadRequest, "请填写吃了什么或上传餐食照片")
		return
	}

	if req.DinerIDs != nil {
		existing, err := s.store.GetMealLog(spaceID, id)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeError(w, http.StatusNotFound, "餐饮记录不存在")
				return
			}
			writeError(w, http.StatusInternalServerError, "更新餐饮记录失败")
			return
		}
		dinerIDs, err := s.sanitizeDiners(spaceID, req.DinerIDs, existing.DinerIDs)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "校验用餐成员失败")
			return
		}
		if len(dinerIDs) == 0 {
			dinerIDs = existing.DinerIDs
		}
		req.DinerIDs = dinerIDs
	}

	updated, err := s.store.UpdateMealLog(currentUser(r).ID, spaceID, id, req)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "餐饮记录不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "更新餐饮记录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"log": updated})
}

// maxMealLogDishes caps how many dishes one meal log can be split into.
const maxMealLogDishes = 20

// handleSetMealLogDishes turns a meal log's content into library dishes and/or links it to existing ones.
func (s *Server) handleSetMealLogDishes(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var req model.MealLogDishesInput
	if err := decodeJSON(r, &req); err != nil || req.Items == nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if len(req.Items) > maxMealLogDishes {
		writeError(w, http.StatusBadRequest, "一条记录关联的菜品过多")
		return
	}
	for _, it := range req.Items {
		if it.Dish == nil {
			continue
		}
		if strings.TrimSpace(it.Dish.Name) == "" {
			writeError(w, http.StatusBadRequest, "请填写菜品名称")
			return
		}
		if !validDishSource(it.Dish.Source) {
			writeError(w, http.StatusBadRequest, "菜品来源无效")
			return
		}
	}

	log, created, err := s.store.SetMealLogDishes(currentUser(r).ID, spaceID, id, req)
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "餐饮记录不存在")
	case errors.Is(err, store.ErrDishNotFound):
		writeError(w, http.StatusBadRequest, "所选菜品不存在，可能已被删除，请刷新后重试")
	case err != nil:
		writeError(w, http.StatusInternalServerError, "保存菜品失败")
	default:
		writeJSON(w, http.StatusOK, map[string]any{"log": log, "dishes": created})
	}
}

func (s *Server) handleDeleteMealLog(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, true)
	if !ok {
		return
	}
	id, err := parsePathID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.DeleteMealLog(spaceID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, http.StatusNotFound, "餐饮记录不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "删除餐饮记录失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// sanitizeDiners keeps only diner ids that are current members of spaceID, or that were already
// on the record (so editing an old log doesn't silently drop someone who has since left).
// The result is never nil, so callers can tell "explicitly empty" from "not provided".
func (s *Server) sanitizeDiners(spaceID int64, requested, previous []int64) ([]int64, error) {
	out := make([]int64, 0, len(requested))
	if len(requested) == 0 {
		return out, nil
	}
	members, err := s.store.ListSpaceMembers(spaceID)
	if err != nil {
		return nil, err
	}
	allowed := make(map[int64]bool, len(members)+len(previous))
	for _, m := range members {
		allowed[m.UserID] = true
	}
	for _, id := range previous {
		allowed[id] = true
	}
	seen := make(map[int64]bool, len(requested))
	for _, id := range requested {
		if allowed[id] && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out, nil
}
