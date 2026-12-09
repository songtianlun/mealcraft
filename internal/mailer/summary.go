package mailer

import (
	"fmt"
	"html"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
)

// SummaryMeal is one logged meal inside a weekly summary day.
type SummaryMeal struct {
	MealType string
	Title    string
	Dishes   []string
	Author   string
	Photos   int
}

// SummaryDay groups logged meals of one calendar date.
type SummaryDay struct {
	Date    string // YYYY-MM-DD
	Weekday int    // 1=Mon ... 7=Sun
	Meals   []SummaryMeal
}

// NameCount is a generic ranked label.
type NameCount struct {
	Name  string
	Count int
}

// PlanBrief is a compact description of a meal plan referenced from a summary.
type PlanBrief struct {
	ID        int64
	Title     string
	StartDate string
	Status    string
	Meals     int
	Dishes    int
}

// WeeklySummary is the computed data rendered into the weekly dining summary email.
type WeeklySummary struct {
	SpaceName    string
	From         string
	To           string
	Days         []SummaryDay // all 7 days, possibly empty
	TotalLogs    int
	DaysLogged   int
	PhotoCount   int
	MealCounts   map[string]int
	TopDishes    []NameCount
	Contributors []NameCount
	WeekPlans    []PlanBrief
	NextPlan     *PlanBrief
	SiteURL      string
}

// BuildWeeklySummaryEmail renders the weekly dining summary (HTML + plain text).
func BuildWeeklySummaryEmail(to []string, sum WeeklySummary) Message {
	spaceName := strings.TrimSpace(sum.SpaceName)
	subject := fmt.Sprintf("每周餐饮总结 · %s ~ %s", shortDate(sum.From), shortDate(sum.To))
	if spaceName != "" {
		subject = fmt.Sprintf("[%s] %s", spaceName, subject)
	}

	var text strings.Builder
	text.WriteString(fmt.Sprintf("每周餐饮总结（%s ~ %s）\n", sum.From, sum.To))
	if spaceName != "" {
		text.WriteString("空间：" + spaceName + "\n")
	}
	text.WriteString(fmt.Sprintf("\n本周共记录 %d 餐，%d/7 天有记录，上传照片 %d 张。\n", sum.TotalLogs, sum.DaysLogged, sum.PhotoCount))

	// ---- Stat tiles ----
	tile := func(value, label string) string {
		size := 22
		if n := len([]rune(value)); n > 6 {
			size = 13
		} else if n > 4 {
			size = 16
		}
		return fmt.Sprintf(`<td style="width:25%%;padding:4px;vertical-align:top;"><div style="background:#faf8f5;border:1px solid #f0ece6;border-radius:12px;padding:12px 6px;text-align:center;">
			<div style="font-size:%dpx;font-weight:700;color:#1c1917;line-height:1.25;min-height:28px;word-break:break-all;">%s</div>
			<div style="font-size:11px;color:#78716c;margin-top:4px;">%s</div></div></td>`, size, html.EscapeString(value), html.EscapeString(label))
	}
	topDish := "—"
	if len(sum.TopDishes) > 0 {
		topDish = sum.TopDishes[0].Name
	}
	tiles := tile(fmt.Sprintf("%d", sum.TotalLogs), "记录餐数") +
		tile(fmt.Sprintf("%d/7", sum.DaysLogged), "记录天数") +
		tile(fmt.Sprintf("%d", sum.PhotoCount), "美食照片") +
		tile(topDish, "本周最爱")

	// ---- Meal type distribution ----
	var mealDist strings.Builder
	var mealDistText []string
	for _, m := range model.ValidMeals {
		c := sum.MealCounts[m]
		mealDistText = append(mealDistText, fmt.Sprintf("%s %d", mealLabels[m], c))
		mealDist.WriteString(fmt.Sprintf(
			`<span style="display:inline-block;margin:3px 6px 3px 0;padding:4px 10px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:12px;font-weight:600;">%s · %d</span>`,
			html.EscapeString(mealLabels[m]), c,
		))
	}
	text.WriteString("餐次分布：" + strings.Join(mealDistText, "，") + "\n")

	// ---- Daily journal ----
	var daysHTML strings.Builder
	text.WriteString("\n=== 每日记录 ===\n")
	for _, d := range sum.Days {
		dayName := dayLabels[d.Weekday]
		label := fmt.Sprintf("%s %s", shortDate(d.Date), dayName)
		if len(d.Meals) == 0 {
			text.WriteString(label + "：未记录\n")
			daysHTML.WriteString(fmt.Sprintf(
				`<tr><td style="padding:10px 12px;border-bottom:1px solid #f5f5f4;vertical-align:top;white-space:nowrap;width:86px;font-size:13px;font-weight:700;color:#a8a29e;">%s</td><td style="padding:10px 12px 10px 0;border-bottom:1px solid #f5f5f4;font-size:12px;color:#a8a29e;">未记录</td></tr>`,
				html.EscapeString(label),
			))
			continue
		}
		var rows strings.Builder
		text.WriteString(label + "\n")
		for _, m := range d.Meals {
			desc := strings.TrimSpace(m.Title)
			if len(m.Dishes) > 0 {
				if desc != "" {
					desc += "："
				}
				desc += strings.Join(m.Dishes, "、")
			}
			if desc == "" {
				desc = "（无描述）"
			}
			extra := ""
			if m.Photos > 0 {
				extra = fmt.Sprintf(" · %d 张照片", m.Photos)
			}
			if m.Author != "" {
				extra += " · " + m.Author
			}
			text.WriteString(fmt.Sprintf("  %s：%s%s\n", mealLabels[m.MealType], desc, extra))
			rows.WriteString(fmt.Sprintf(
				`<div style="margin:2px 0;font-size:13px;line-height:1.6;color:#292524;"><span style="display:inline-block;min-width:34px;padding:1px 6px;margin-right:6px;border-radius:6px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:600;text-align:center;">%s</span>%s<span style="color:#a8a29e;font-size:11px;">%s</span></div>`,
				html.EscapeString(mealLabels[m.MealType]), html.EscapeString(desc), html.EscapeString(extra),
			))
		}
		daysHTML.WriteString(fmt.Sprintf(
			`<tr><td style="padding:10px 12px;border-bottom:1px solid #f5f5f4;vertical-align:top;white-space:nowrap;width:86px;font-size:13px;font-weight:700;color:#1c1917;">%s</td><td style="padding:8px 12px 8px 0;border-bottom:1px solid #f5f5f4;vertical-align:top;">%s</td></tr>`,
			html.EscapeString(label), rows.String(),
		))
	}

	// ---- Top dishes / contributors ----
	rankList := func(title string, items []NameCount, unit string) string {
		if len(items) == 0 {
			return ""
		}
		var b strings.Builder
		text.WriteString("\n" + title + "：")
		parts := make([]string, 0, len(items))
		for i, it := range items {
			parts = append(parts, fmt.Sprintf("%s(%d)", it.Name, it.Count))
			b.WriteString(fmt.Sprintf(
				`<tr><td style="padding:6px 0;font-size:13px;color:#57534e;width:22px;">%d.</td><td style="padding:6px 0;font-size:13px;color:#1c1917;font-weight:500;">%s</td><td style="padding:6px 0;font-size:12px;color:#b45309;text-align:right;white-space:nowrap;">%d %s</td></tr>`,
				i+1, html.EscapeString(it.Name), it.Count, unit,
			))
		}
		text.WriteString(strings.Join(parts, "、") + "\n")
		return fmt.Sprintf(`<h3 style="margin:22px 0 6px;font-size:15px;color:#1c1917;">%s</h3><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%">%s</table>`,
			html.EscapeString(title), b.String())
	}
	topDishesHTML := rankList("本周常吃菜品", sum.TopDishes, "次")
	contribHTML := rankList("记录贡献", sum.Contributors, "餐")

	// ---- Plans ----
	base := strings.TrimRight(strings.TrimSpace(sum.SiteURL), "/")
	planLine := func(p PlanBrief) string {
		status := "草稿"
		if p.Status == model.PlanConfirmed {
			status = "已确认"
		}
		meta := fmt.Sprintf("%s · %d 顿 · %d 道菜", status, p.Meals, p.Dishes)
		if p.StartDate != "" {
			meta = "起始 " + p.StartDate + " · " + meta
		}
		titleHTML := html.EscapeString(p.Title)
		if base != "" {
			titleHTML = fmt.Sprintf(`<a href="%s" style="color:#b45309;text-decoration:none;">%s</a>`, html.EscapeString(fmt.Sprintf("%s/plans/%d", base, p.ID)), titleHTML)
		}
		return fmt.Sprintf(`<div style="padding:10px 12px;margin-top:6px;border:1px solid #f0ece6;border-radius:10px;"><div style="font-size:14px;font-weight:600;color:#1c1917;">%s</div><div style="font-size:12px;color:#78716c;margin-top:2px;">%s</div></div>`,
			titleHTML, html.EscapeString(meta))
	}
	var plansHTML strings.Builder
	if len(sum.WeekPlans) > 0 {
		plansHTML.WriteString(`<h3 style="margin:22px 0 4px;font-size:15px;color:#1c1917;">本周菜谱规划</h3>`)
		text.WriteString("\n本周菜谱规划：\n")
		for _, p := range sum.WeekPlans {
			plansHTML.WriteString(planLine(p))
			text.WriteString(fmt.Sprintf("  - %s（起始 %s）\n", p.Title, p.StartDate))
		}
	}
	if sum.NextPlan != nil {
		plansHTML.WriteString(`<h3 style="margin:22px 0 4px;font-size:15px;color:#1c1917;">下周预告</h3>`)
		plansHTML.WriteString(planLine(*sum.NextPlan))
		text.WriteString(fmt.Sprintf("\n下周预告：%s（起始 %s）\n", sum.NextPlan.Title, sum.NextPlan.StartDate))
	}

	emptyHint := ""
	if sum.TotalLogs == 0 {
		emptyHint = `<div style="margin:16px 0 0;padding:12px 14px;background:#fffbeb;border-left:3px solid #d97706;border-radius:8px;font-size:13px;line-height:1.6;color:#78350f;">这一周还没有饮食记录。随手拍下每一餐，下周的总结会更丰富哦～</div>`
		text.WriteString("\n这一周还没有饮食记录，随手记录每一餐吧。\n")
	}

	cta := ""
	if base != "" {
		cta = fmt.Sprintf(`<div style="text-align:center;margin-top:24px;"><a href="%s/logs" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;padding:10px 22px;border-radius:10px;font-weight:600;font-size:14px;">打开 MealCraft 查看饮食日记</a></div>`, html.EscapeString(base))
		text.WriteString("\n在线查看：" + base + "/logs\n")
	}

	headerMeta := fmt.Sprintf("%s ~ %s", sum.From, sum.To)
	if spaceName != "" {
		headerMeta += " · " + spaceName
	}

	body := fmt.Sprintf(`<!doctype html>
<html><body style="margin:0;padding:20px;background:#faf8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#292524;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;overflow:hidden;">
    <div style="background:#d97706;padding:20px 24px;color:#ffffff;">
      <div style="font-size:12px;opacity:0.9;letter-spacing:0.4px;">MEALCRAFT · 每周餐饮总结</div>
      <div style="font-size:21px;font-weight:700;margin-top:4px;">这一周，吃得怎么样？</div>
      <div style="font-size:12px;opacity:0.92;margin-top:4px;">%s</div>
    </div>
    <div style="padding:20px 20px 24px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%"><tr>%s</tr></table>
      <div style="margin-top:12px;">%s</div>
      %s
      <h3 style="margin:22px 0 8px;font-size:15px;color:#1c1917;">每日记录</h3>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%" style="border:1px solid #f0ece6;border-radius:12px;overflow:hidden;">%s</table>
      %s
      %s
      %s
      %s
      <div style="margin-top:24px;padding-top:14px;border-top:1px solid #f5f5f4;font-size:11px;color:#a8a29e;text-align:center;">
        这是一封由 MealCraft 定时邮件策略自动发送的邮件，可在「定时邮件」中关闭或调整接收人。
      </div>
    </div>
  </div>
</body></html>`,
		html.EscapeString(headerMeta), tiles, mealDist.String(), emptyHint, daysHTML.String(),
		topDishesHTML, contribHTML, plansHTML.String(), cta,
	)

	return Message{To: to, Subject: subject, Text: text.String(), HTML: body}
}

func shortDate(d string) string {
	if len(d) == 10 {
		return d[5:7] + "/" + d[8:10]
	}
	return d
}
