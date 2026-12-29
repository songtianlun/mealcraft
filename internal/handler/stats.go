package handler

import (
	"net/http"
	"strconv"
	"strings"
	"time"
)

// handleMealStats returns aggregated meal statistics for ?from=&to= (both optional, inclusive),
// optionally limited to the meals one member ate (?diner=ID).
func (s *Server) handleMealStats(w http.ResponseWriter, r *http.Request) {
	spaceID, ok := s.resolveSpace(w, r, false)
	if !ok {
		return
	}
	q := r.URL.Query()
	from := strings.TrimSpace(q.Get("from"))
	to := strings.TrimSpace(q.Get("to"))
	for _, d := range []string{from, to} {
		if d == "" {
			continue
		}
		if _, err := time.Parse("2006-01-02", d); err != nil {
			writeError(w, http.StatusBadRequest, "日期格式需为 YYYY-MM-DD")
			return
		}
	}
	if from != "" && to != "" && from > to {
		writeError(w, http.StatusBadRequest, "开始日期不能晚于结束日期")
		return
	}
	var dinerID int64
	if raw := strings.TrimSpace(q.Get("diner")); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			writeError(w, http.StatusBadRequest, "无效的用餐成员")
			return
		}
		dinerID = id
	}

	stats, err := s.store.MealStats(spaceID, from, to, dinerID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取统计数据失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"stats": stats})
}
