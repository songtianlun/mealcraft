// Package notify implements scheduled email policies (weekly dining summary, meal plan notice)
// with idempotent delivery, bounded retries, catch-up after downtime, and a full audit log.
package notify

import (
	"context"
	"errors"
	"fmt"
	"log"
	"runtime/debug"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/songtianlun/mealcraft/internal/mailer"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/service"
	"github.com/songtianlun/mealcraft/internal/store"
)

const (
	// DefaultTickInterval is how often the scheduler evaluates due policies.
	DefaultTickInterval = 30 * time.Second
	// CatchUpWindow bounds how late a missed occurrence (e.g. server downtime) may still be delivered.
	CatchUpWindow = 12 * time.Hour
	// MaxAttempts is the maximum number of failed/skipped attempts per scheduled delivery.
	MaxAttempts = 3
	// RetryBackoff is the minimum delay between attempts for the same scheduled delivery.
	RetryBackoff = 10 * time.Minute
	// LogRetention controls how long mail audit records are kept.
	LogRetention = 365 * 24 * time.Hour
	// MaxRecipients caps the recipients per policy run.
	MaxRecipients = 50
)

// ErrNothingToSend is returned by manual runs when there is no content to send (e.g. no plan).
var ErrNothingToSend = errors.New("nothing to send")

// Service evaluates scheduled mail policies and dispatches emails.
type Service struct {
	store *store.Store
	send  mailer.Sender
	loc   *time.Location
	now   func() time.Time

	mu        sync.Mutex // serializes scheduled ticks and manual runs to avoid duplicate deliveries
	lastPrune time.Time
}

// New creates a notify service. send is invoked for every outbound message.
func New(st *store.Store, send mailer.Sender) *Service {
	return &Service{store: st, send: send, loc: time.Local, now: time.Now}
}

// SetClock overrides the clock and location (tests).
func (s *Service) SetClock(now func() time.Time, loc *time.Location) {
	if now != nil {
		s.now = now
	}
	if loc != nil {
		s.loc = loc
	}
}

// Location returns the time zone used to evaluate schedules.
func (s *Service) Location() *time.Location { return s.loc }

// Start runs the scheduler loop until ctx is cancelled.
func (s *Service) Start(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = DefaultTickInterval
	}
	go func() {
		log.Printf("mail scheduler started (tz=%s, interval=%s)", s.loc.String(), interval)
		// Small initial delay so startup work (migrations, HTTP listen) settles first.
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			s.safeTick()
			select {
			case <-ctx.Done():
				log.Printf("mail scheduler stopped")
				return
			case <-ticker.C:
			}
		}
	}()
}

func (s *Service) safeTick() {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("mail scheduler panic recovered: %v\n%s", r, debug.Stack())
		}
	}()
	s.Tick()
}

// Tick evaluates every enabled policy once and dispatches due deliveries.
func (s *Service) Tick() {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now().In(s.loc)
	policies, err := s.store.ListEnabledMailPolicies()
	if err != nil {
		log.Printf("mail scheduler: list policies: %v", err)
		return
	}
	for _, p := range policies {
		switch p.Kind {
		case model.MailKindWeeklySummary:
			s.tickWeeklySummary(p, now)
		case model.MailKindPlanNotice:
			s.tickPlanNotice(p, now)
		}
	}

	if now.Sub(s.lastPrune) > 24*time.Hour {
		s.lastPrune = now
		if n, err := s.store.PruneMailLogs(now.Add(-LogRetention)); err != nil {
			log.Printf("mail scheduler: prune logs: %v", err)
		} else if n > 0 {
			log.Printf("mail scheduler: pruned %d old mail log(s)", n)
		}
	}
}

// LastWeeklyOccurrence returns the most recent scheduled time (<= now) for a weekday (1=Mon..7=Sun) at HH:MM.
func LastWeeklyOccurrence(now time.Time, weekday, hour, minute int) time.Time {
	target := time.Weekday(weekday % 7) // 7 (Sun) -> 0
	t := time.Date(now.Year(), now.Month(), now.Day(), hour, minute, 0, 0, now.Location())
	diff := (int(now.Weekday()) - int(target) + 7) % 7
	t = t.AddDate(0, 0, -diff)
	if t.After(now) {
		t = t.AddDate(0, 0, -7)
	}
	return t
}

// NextRunAt returns the next scheduled time of a weekly policy after now (for UI display).
func NextRunAt(p model.MailPolicy, now time.Time) *time.Time {
	if p.Kind != model.MailKindWeeklySummary {
		return nil
	}
	h, m, err := store.ParseSendTime(p.SendTime)
	if err != nil {
		return nil
	}
	t := LastWeeklyOccurrence(now, p.Weekday, h, m).AddDate(0, 0, 7)
	return &t
}

func (s *Service) tickWeeklySummary(p model.MailPolicy, now time.Time) {
	h, m, err := store.ParseSendTime(p.SendTime)
	if err != nil || p.Weekday < 1 || p.Weekday > 7 {
		return
	}
	occ := LastWeeklyOccurrence(now, p.Weekday, h, m)
	if !isDue(occ, now, p.UpdatedAt) {
		return
	}
	key := fmt.Sprintf("%s:%d:%s", p.Kind, p.SpaceID, occ.Format("2006-01-02"))
	s.deliver(p, key, 0, model.MailTriggerSchedule, 0, func() (mailer.Message, error) {
		return s.buildWeeklySummary(p.SpaceID, occ)
	})
}

func (s *Service) tickPlanNotice(p model.MailPolicy, now time.Time) {
	h, m, err := store.ParseSendTime(p.SendTime)
	if err != nil {
		return
	}
	today := now.Format("2006-01-02")
	occ := time.Date(now.Year(), now.Month(), now.Day(), h, m, 0, 0, now.Location())
	if !isDue(occ, now, p.UpdatedAt) {
		return
	}
	plans, err := s.store.ListPlans(p.SpaceID)
	if err != nil {
		log.Printf("mail scheduler: list plans for space %d: %v", p.SpaceID, err)
		return
	}
	for _, plan := range plans {
		if plan.StartDate != today || len(plan.Items) == 0 {
			continue
		}
		// Plans created after the scheduled moment are not retro-notified.
		if plan.CreatedAt.After(occ) {
			continue
		}
		planID := plan.ID
		key := fmt.Sprintf("%s:%d:%d:%s", p.Kind, p.SpaceID, planID, plan.StartDate)
		s.deliver(p, key, planID, model.MailTriggerSchedule, 0, func() (mailer.Message, error) {
			return s.buildPlanNotice(p.SpaceID, planID, now)
		})
	}
}

// isDue reports whether a scheduled occurrence should be processed now:
// it has passed, is still inside the catch-up window, and happened after the policy's last change
// (so enabling/editing a policy never triggers an immediate retroactive send).
func isDue(occ, now, policyUpdatedAt time.Time) bool {
	if occ.After(now) || now.Sub(occ) > CatchUpWindow {
		return false
	}
	return occ.After(policyUpdatedAt)
}

// RunResult summarizes a manual policy run.
type RunResult struct {
	Logs    []model.MailLog `json:"logs"`
	Sent    int             `json:"sent"`
	Failed  int             `json:"failed"`
	Skipped int             `json:"skipped"`
}

// RunNow manually executes a policy immediately (ignores schedule and dedupe), returning audit logs.
func (s *Service) RunNow(p model.MailPolicy, actorID, planID int64) (RunResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.now().In(s.loc)
	switch p.Kind {
	case model.MailKindWeeklySummary:
		key := fmt.Sprintf("%s:%d:%s", p.Kind, p.SpaceID, now.Format("2006-01-02"))
		return s.deliver(p, key, 0, model.MailTriggerManual, actorID, func() (mailer.Message, error) {
			return s.buildWeeklySummary(p.SpaceID, now)
		}), nil
	case model.MailKindPlanNotice:
		plan, err := s.pickPlanForNotice(p.SpaceID, planID, now)
		if err != nil {
			return RunResult{}, err
		}
		key := fmt.Sprintf("%s:%d:%d:%s", p.Kind, p.SpaceID, plan.ID, plan.StartDate)
		return s.deliver(p, key, plan.ID, model.MailTriggerManual, actorID, func() (mailer.Message, error) {
			return s.buildPlanNotice(p.SpaceID, plan.ID, now)
		}), nil
	}
	return RunResult{}, fmt.Errorf("unknown policy kind %q", p.Kind)
}

func (s *Service) pickPlanForNotice(spaceID, planID int64, now time.Time) (model.MealPlan, error) {
	plans, err := s.store.ListPlans(spaceID)
	if err != nil {
		return model.MealPlan{}, err
	}
	if planID > 0 {
		for _, p := range plans {
			if p.ID == planID {
				return p, nil
			}
		}
		return model.MealPlan{}, store.ErrNotFound
	}
	today := now.Format("2006-01-02")
	var best *model.MealPlan
	// Prefer: a plan starting today -> the nearest upcoming plan -> the most recent past plan -> newest created.
	score := func(p model.MealPlan) (int, string) {
		switch {
		case p.StartDate == today:
			return 0, ""
		case p.StartDate > today:
			return 1, p.StartDate
		case p.StartDate != "":
			return 2, invertDate(p.StartDate)
		default:
			return 3, ""
		}
	}
	for i := range plans {
		if len(plans[i].Items) == 0 {
			continue
		}
		if best == nil {
			best = &plans[i]
			continue
		}
		a, ak := score(plans[i])
		b, bk := score(*best)
		if a < b || (a == b && ak < bk) {
			best = &plans[i]
		}
	}
	if best == nil {
		return model.MealPlan{}, ErrNothingToSend
	}
	return *best, nil
}

func invertDate(d string) string {
	var b strings.Builder
	for _, r := range d {
		if r >= '0' && r <= '9' {
			b.WriteRune('9' - r + '0')
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// deliver resolves recipients and sends one message per recipient, recording each attempt.
// For scheduled runs it enforces idempotency per (occurrence, recipient) plus bounded retries.
func (s *Service) deliver(p model.MailPolicy, key string, planID int64, trigger string, actorID int64, build func() (mailer.Message, error)) RunResult {
	var res RunResult
	now := s.now()
	scheduled := trigger == model.MailTriggerSchedule

	record := func(l model.MailLog) {
		l.SpaceID = p.SpaceID
		l.PolicyID = p.ID
		l.PlanID = planID
		l.Kind = p.Kind
		l.Trigger = trigger
		l.TriggeredBy = actorID
		if l.CreatedAt.IsZero() {
			l.CreatedAt = s.now().UTC()
		}
		saved, err := s.store.InsertMailLog(l)
		if err != nil {
			log.Printf("mail scheduler: write audit log: %v", err)
		}
		res.Logs = append(res.Logs, saved)
		switch l.Status {
		case model.MailStatusSuccess:
			res.Sent++
		case model.MailStatusFailed:
			res.Failed++
		default:
			res.Skipped++
		}
	}
	canAttempt := func(k string) (bool, int) {
		if !scheduled {
			return true, 1
		}
		st, err := s.store.GetMailDeliveryState(k)
		if err != nil {
			log.Printf("mail scheduler: delivery state %s: %v", k, err)
			return false, 0
		}
		if st.Delivered || st.Attempts >= MaxAttempts {
			return false, 0
		}
		if st.Attempts > 0 && now.Sub(st.LastAttemptAt) < RetryBackoff {
			return false, 0
		}
		return true, st.Attempts + 1
	}

	// Policy-level guard (no recipients / SMTP off) uses the base key.
	ok, baseAttempt := canAttempt(key)
	if !ok {
		return res
	}

	recipients, err := s.resolveRecipients(p)
	if err != nil {
		record(model.MailLog{Status: model.MailStatusFailed, Error: "解析收件人失败：" + err.Error(), DedupeKey: key, Attempt: baseAttempt})
		s.finish(p, res, now)
		return res
	}
	if len(recipients) == 0 {
		record(model.MailLog{Status: model.MailStatusSkipped, Error: "没有可用的收件人：请成员在账户中填写通知邮箱，或在策略中添加额外邮箱", DedupeKey: key, Attempt: baseAttempt})
		s.finish(p, res, now)
		return res
	}

	type pending struct {
		email   string
		attempt int
	}
	var todo []pending
	for _, r := range recipients {
		if ok, attempt := canAttempt(key + "|" + strings.ToLower(r)); ok {
			todo = append(todo, pending{email: r, attempt: attempt})
		}
	}
	if len(todo) == 0 {
		return res
	}

	smtpCfg, err := s.store.GetSMTPConfig()
	if err != nil || !mailer.IsReady(smtpCfg) {
		record(model.MailLog{Status: model.MailStatusSkipped, Recipients: recipients, Error: "邮件服务（SMTP）未配置或未启用", DedupeKey: key, Attempt: baseAttempt})
		s.finish(p, res, now)
		return res
	}

	msg, err := build()
	if err != nil {
		status := model.MailStatusFailed
		reason := "生成邮件内容失败：" + err.Error()
		if errors.Is(err, ErrNothingToSend) || errors.Is(err, store.ErrNotFound) {
			status = model.MailStatusSkipped
			reason = "没有可发送的内容"
		}
		record(model.MailLog{Status: status, Recipients: recipients, Error: reason, DedupeKey: key, Attempt: baseAttempt})
		s.finish(p, res, now)
		return res
	}

	for _, t := range todo {
		m := msg
		m.To = []string{t.email}
		start := time.Now()
		sendErr := s.safeSend(smtpCfg, m)
		l := model.MailLog{
			Subject:    m.Subject,
			Recipients: []string{t.email},
			DedupeKey:  key + "|" + strings.ToLower(t.email),
			Attempt:    t.attempt,
			DurationMs: time.Since(start).Milliseconds(),
			Status:     model.MailStatusSuccess,
		}
		if sendErr != nil {
			l.Status = model.MailStatusFailed
			l.Error = sendErr.Error()
			log.Printf("mail: %s to %s failed (attempt %d): %v", p.Kind, t.email, t.attempt, sendErr)
		}
		record(l)
	}
	s.finish(p, res, now)
	return res
}

func (s *Service) safeSend(cfg model.SMTPConfig, msg mailer.Message) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("发送过程中出现异常: %v", r)
		}
	}()
	return s.send(cfg, msg)
}

func (s *Service) finish(p model.MailPolicy, res RunResult, at time.Time) {
	if len(res.Logs) == 0 {
		return
	}
	status := model.MailStatusSuccess
	errMsg := ""
	switch {
	case res.Failed > 0 && res.Sent > 0:
		status = model.MailStatusFailed
		errMsg = fmt.Sprintf("部分发送失败：成功 %d，失败 %d", res.Sent, res.Failed)
	case res.Failed > 0:
		status = model.MailStatusFailed
	case res.Sent == 0:
		status = model.MailStatusSkipped
	}
	if errMsg == "" && status != model.MailStatusSuccess {
		for _, l := range res.Logs {
			if l.Error != "" {
				errMsg = l.Error
				break
			}
		}
	}
	if err := s.store.RecordMailPolicyRun(p.ID, at, status, errMsg); err != nil {
		log.Printf("mail scheduler: record policy run: %v", err)
	}
}

// resolveRecipients expands a policy's recipient configuration to a validated, de-duplicated email list.
func (s *Service) resolveRecipients(p model.MailPolicy) ([]string, error) {
	cands, err := s.store.ListMailRecipientCandidates(p.SpaceID)
	if err != nil {
		return nil, err
	}
	selected := make(map[int64]bool, len(p.RecipientUserIDs))
	for _, id := range p.RecipientUserIDs {
		selected[id] = true
	}
	raw := make([]string, 0, len(cands)+len(p.ExtraEmails))
	for _, c := range cands {
		if !c.HasEmail || c.Disabled {
			continue
		}
		if p.RecipientMode == model.MailRecipientsSelected && !selected[c.UserID] {
			continue
		}
		raw = append(raw, c.Email)
	}
	if p.RecipientMode == model.MailRecipientsSelected {
		raw = append(raw, p.ExtraEmails...)
	}
	// Validate individually so one malformed stored address never blocks the rest.
	out := make([]string, 0, len(raw))
	seen := map[string]bool{}
	for _, r := range raw {
		parsed, err := mailer.ParseEmails([]string{r}, 1)
		if err != nil {
			continue
		}
		k := strings.ToLower(parsed[0])
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, parsed[0])
		if len(out) >= MaxRecipients {
			break
		}
	}
	return out, nil
}

func (s *Service) siteURL() string {
	cfg, err := s.store.GetSMTPConfig()
	if err != nil {
		return ""
	}
	return strings.TrimRight(strings.TrimSpace(cfg.SiteURL), "/")
}

// BuildWeeklySummaryData computes the 7-day dining summary ending on `end` (inclusive).
func (s *Service) BuildWeeklySummaryData(spaceID int64, end time.Time) (mailer.WeeklySummary, error) {
	end = end.In(s.loc)
	endDay := time.Date(end.Year(), end.Month(), end.Day(), 0, 0, 0, 0, s.loc)
	startDay := endDay.AddDate(0, 0, -6)
	from, to := startDay.Format("2006-01-02"), endDay.Format("2006-01-02")

	spaceName, _ := s.store.GetSpaceName(spaceID)
	logs, err := s.store.ListMealLogs(spaceID, from, to)
	if err != nil {
		return mailer.WeeklySummary{}, err
	}
	dishes, err := s.store.ListDishes(spaceID)
	if err != nil {
		return mailer.WeeklySummary{}, err
	}
	dishNames := make(map[int64]string, len(dishes))
	for _, d := range dishes {
		dishNames[d.ID] = d.Name
	}

	sum := mailer.WeeklySummary{
		SpaceName:  spaceName,
		From:       from,
		To:         to,
		MealCounts: map[string]int{},
		SiteURL:    s.siteURL(),
	}
	byDate := map[string][]model.MealLog{}
	dishCount := map[string]int{}
	authorCount := map[string]int{}
	for _, l := range logs {
		byDate[l.LogDate] = append(byDate[l.LogDate], l)
		sum.TotalLogs++
		sum.PhotoCount += len(l.Images)
		sum.MealCounts[l.MealType]++
		if l.AuthorName != "" {
			authorCount[l.AuthorName]++
		}
		for _, id := range l.DishIDs {
			if n := dishNames[id]; n != "" {
				dishCount[n]++
			}
		}
	}
	for i := 0; i < 7; i++ {
		day := startDay.AddDate(0, 0, i)
		ds := day.Format("2006-01-02")
		wd := int(day.Weekday())
		if wd == 0 {
			wd = 7
		}
		sd := mailer.SummaryDay{Date: ds, Weekday: wd}
		entries := byDate[ds]
		// ListMealLogs orders by date DESC then meal; keep meal order within the day.
		for _, l := range entries {
			names := make([]string, 0, len(l.DishIDs))
			for _, id := range l.DishIDs {
				if n := dishNames[id]; n != "" {
					names = append(names, n)
				}
			}
			sd.Meals = append(sd.Meals, mailer.SummaryMeal{MealType: l.MealType, Title: l.Title, Dishes: names, Author: l.AuthorName, Photos: len(l.Images)})
		}
		if len(sd.Meals) > 0 {
			sum.DaysLogged++
		}
		sum.Days = append(sum.Days, sd)
	}
	sum.TopDishes = topN(dishCount, 5)
	sum.Contributors = topN(authorCount, 5)

	plans, err := s.store.ListPlans(spaceID)
	if err != nil {
		return sum, err
	}
	nextFrom := endDay.AddDate(0, 0, 1).Format("2006-01-02")
	nextTo := endDay.AddDate(0, 0, 7).Format("2006-01-02")
	weekFrom := startDay.AddDate(0, 0, -6).Format("2006-01-02") // plans that overlap the week
	for _, p := range plans {
		if p.StartDate == "" {
			continue
		}
		brief := mailer.PlanBrief{ID: p.ID, Title: p.Title, StartDate: p.StartDate, Status: p.Status, Meals: len(p.Slots), Dishes: len(p.Items)}
		if p.StartDate >= weekFrom && p.StartDate <= to {
			sum.WeekPlans = append(sum.WeekPlans, brief)
		} else if p.StartDate >= nextFrom && p.StartDate <= nextTo {
			if sum.NextPlan == nil || p.StartDate < sum.NextPlan.StartDate {
				b := brief
				sum.NextPlan = &b
			}
		}
	}
	sort.Slice(sum.WeekPlans, func(i, j int) bool { return sum.WeekPlans[i].StartDate < sum.WeekPlans[j].StartDate })
	if len(sum.WeekPlans) > 3 {
		sum.WeekPlans = sum.WeekPlans[len(sum.WeekPlans)-3:]
	}
	return sum, nil
}

func (s *Service) buildWeeklySummary(spaceID int64, end time.Time) (mailer.Message, error) {
	sum, err := s.BuildWeeklySummaryData(spaceID, end)
	if err != nil {
		return mailer.Message{}, err
	}
	return mailer.BuildWeeklySummaryEmail(nil, sum), nil
}

func (s *Service) buildPlanNotice(spaceID, planID int64, now time.Time) (mailer.Message, error) {
	plan, checks, err := s.store.GetPlan(spaceID, planID)
	if err != nil {
		return mailer.Message{}, err
	}
	if len(plan.Items) == 0 {
		return mailer.Message{}, ErrNothingToSend
	}
	plan.Groceries = service.AggregateGroceries(plan.Items, checks)
	spaceName, _ := s.store.GetSpaceName(spaceID)
	return mailer.BuildPlanShareEmail(plan, mailer.PlanEmailOptions{
		SpaceName:         spaceName,
		SiteURL:           s.siteURL(),
		Note:              planNoticeNote(plan, now.In(s.loc)),
		IncludeGroceries:  true,
		IncludeSeasonings: true,
		Subject:           planNoticeSubject(plan, spaceName, now.In(s.loc)),
		HeaderLabel:       "MEALCRAFT · 菜谱通知",
		FooterText:        "这是一封由 MealCraft 定时邮件策略自动发送的邮件，可在「定时邮件」中关闭或调整接收人。",
	}), nil
}

func planNoticeSubject(plan model.MealPlan, spaceName string, now time.Time) string {
	title := strings.TrimSpace(plan.Title)
	if title == "" {
		title = "菜谱规划"
	}
	var subj string
	switch {
	case plan.StartDate == now.Format("2006-01-02"):
		subj = "今天开始：" + title
	case plan.StartDate != "":
		subj = fmt.Sprintf("菜谱通知：%s（%s 起）", title, plan.StartDate)
	default:
		subj = "菜谱通知：" + title
	}
	if spaceName != "" {
		subj = fmt.Sprintf("[%s] %s", spaceName, subj)
	}
	return subj
}

var mealNames = map[string]string{
	model.MealBreakfast: "早餐",
	model.MealLunch:     "午餐",
	model.MealDinner:    "晚餐",
	model.MealSnack:     "加餐",
}

func planNoticeNote(plan model.MealPlan, now time.Time) string {
	var b strings.Builder
	if plan.StartDate == now.Format("2006-01-02") {
		b.WriteString("早上好！今天起开始执行这份菜谱规划，采买清单已经为你汇总好了。")
	} else {
		b.WriteString("这是一份菜谱规划通知，采买清单已经为你汇总好了。")
	}
	wd := int(now.Weekday())
	if wd == 0 {
		wd = 7
	}
	var lines []string
	for _, m := range model.ValidMeals {
		var names []string
		for _, it := range plan.Items {
			if it.DayOfWeek == wd && it.MealType == m {
				names = append(names, it.DishName)
			}
		}
		if len(names) > 0 {
			lines = append(lines, mealNames[m]+"："+strings.Join(names, "、"))
		}
	}
	if len(lines) > 0 {
		b.WriteString("\n今日安排 —— " + strings.Join(lines, "；"))
	}
	return b.String()
}

func topN(m map[string]int, n int) []mailer.NameCount {
	out := make([]mailer.NameCount, 0, len(m))
	for k, v := range m {
		out = append(out, mailer.NameCount{Name: k, Count: v})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	if len(out) > n {
		out = out[:n]
	}
	return out
}
