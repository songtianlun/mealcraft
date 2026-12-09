package mailer

import (
	"fmt"
	"html"
	"sort"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/service"
)

var dayLabels = map[int]string{
	1: "周一",
	2: "周二",
	3: "周三",
	4: "周四",
	5: "周五",
	6: "周六",
	7: "周日",
}

var mealLabels = map[string]string{
	model.MealBreakfast: "早餐",
	model.MealLunch:     "午餐",
	model.MealDinner:    "晚餐",
	model.MealSnack:     "加餐",
}

// BuildTestEmail constructs a clean verification email for testing SMTP configuration.
func BuildTestEmail(to, siteURL string) Message {
	subject := "MealCraft 邮件服务测试成功"
	text := fmt.Sprintf("你好！\n\n这是一封来自 MealCraft 的测试邮件，说明你的 SMTP 邮件服务已配置成功。\n\n访问地址：%s\n", siteURL)
	linkHTML := ""
	if siteURL != "" {
		escURL := html.EscapeString(siteURL)
		linkHTML = fmt.Sprintf(`<p style="margin:20px 0 0;"><a href="%s" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:600;font-size:14px;">打开 MealCraft</a></p>`, escURL)
	}
	body := fmt.Sprintf(`<!doctype html>
<html><body style="margin:0;padding:24px;background:#faf8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#292524;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;overflow:hidden;">
    <div style="background:#d97706;padding:20px 24px;color:#ffffff;">
      <div style="font-size:18px;font-weight:700;letter-spacing:0.2px;">MealCraft</div>
      <div style="font-size:12px;opacity:0.9;margin-top:2px;">日常菜谱规划与采买清单</div>
    </div>
    <div style="padding:24px;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#1c1917;">SMTP 邮件服务配置成功</h2>
      <p style="margin:0;font-size:14px;line-height:1.7;color:#57534e;">
        这是一封测试邮件，收件地址为 <strong>%s</strong>。收到此邮件即表示你的 SMTP 发信配置已可用，现在可以直接发送专属邀请注册邮件以及分享菜谱到邮箱。
      </p>
      %s
    </div>
  </div>
</body></html>`, html.EscapeString(to), linkHTML)
	return Message{
		To:      []string{to},
		Subject: subject,
		Text:    text,
		HTML:    body,
	}
}

// BuildInviteEmail builds a branded exclusive registration invitation email.
func BuildInviteEmail(to, inviterName string, inv model.InviteCode, siteURL string) Message {
	base := strings.TrimRight(siteURL, "/")
	inviteLink := base + "/?invite=" + inv.Code
	expireDesc := "永不过期"
	if inv.ExpiresAt != nil {
		expireDesc = inv.ExpiresAt.Local().Format("2006-01-02 15:04")
	}
	usesDesc := "不限次数"
	if inv.MaxUses > 0 {
		usesDesc = fmt.Sprintf("限用 %d 次（专属邀请）", inv.MaxUses)
	}
	if strings.TrimSpace(inviterName) == "" {
		inviterName = "管理员"
	}

	subject := fmt.Sprintf("%s 邀请你加入 MealCraft 菜谱规划", inviterName)
	text := fmt.Sprintf(
		"%s 邀请你加入 MealCraft 日常菜谱规划与采买清单。\n\n"+
			"专属注册链接：%s\n"+
			"邀请码：%s\n"+
			"使用限制：%s\n"+
			"有效期至：%s\n",
		inviterName, inviteLink, inv.Code, usesDesc, expireDesc,
	)

	escInviter := html.EscapeString(inviterName)
	escLink := html.EscapeString(inviteLink)
	escCode := html.EscapeString(inv.Code)
	escNote := ""
	if strings.TrimSpace(inv.Note) != "" {
		escNote = fmt.Sprintf(`<p style="margin:12px 0 0;font-size:13px;color:#78716c;">备注：%s</p>`, html.EscapeString(inv.Note))
	}

	body := fmt.Sprintf(`<!doctype html>
<html><body style="margin:0;padding:24px;background:#faf8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#292524;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;overflow:hidden;">
    <div style="background:#d97706;padding:22px 24px;color:#ffffff;">
      <div style="font-size:19px;font-weight:700;">MealCraft</div>
      <div style="font-size:12px;opacity:0.92;margin-top:2px;">日常菜谱规划与一站式食材采买统计</div>
    </div>
    <div style="padding:26px 24px;">
      <h2 style="margin:0 0 10px;font-size:19px;color:#1c1917;">你收到一份专属注册邀请</h2>
      <p style="margin:0;font-size:14px;line-height:1.7;color:#57534e;">
        <strong>%s</strong> 邀请你加入 MealCraft，一起记录拿手菜、规划每周三餐并自动汇总采买清单。
      </p>
      %s
      <div style="margin:20px 0;padding:16px;background:#fffbeb;border:1px solid #fde68a;border-radius:12px;text-align:center;">
        <div style="font-size:12px;color:#92400e;margin-bottom:6px;">你的专属邀请码</div>
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:24px;font-weight:700;letter-spacing:2px;color:#1c1917;">%s</div>
        <div style="font-size:12px;color:#78716c;margin-top:8px;">%s · 有效期至 %s</div>
      </div>
      <div style="text-align:center;margin:22px 0 16px;">
        <a href="%s" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:12px;font-weight:600;font-size:15px;">立即接受邀请并注册</a>
      </div>
      <p style="margin:14px 0 0;font-size:12px;line-height:1.6;color:#a8a29e;word-break:break-all;">
        如果按钮无法点击，请复制以下链接到浏览器打开：<br/>%s
      </p>
    </div>
  </div>
</body></html>`, escInviter, escNote, escCode, html.EscapeString(usesDesc), html.EscapeString(expireDesc), escLink, escLink)

	return Message{
		To:      []string{to},
		Subject: subject,
		Text:    text,
		HTML:    body,
	}
}

// PlanEmailOptions controls what sections are included when emailing a meal plan.
type PlanEmailOptions struct {
	Recipients        []string
	SenderName        string
	SpaceName         string
	SiteURL           string
	Note              string
	IncludeGroceries  bool
	IncludeSeasonings bool
	// Optional overrides used by scheduled notifications.
	Subject     string
	HeaderLabel string
	FooterText  string
}

// BuildPlanShareEmail builds a responsive HTML + plain-text email containing a meal plan and shopping list.
func BuildPlanShareEmail(plan model.MealPlan, opts PlanEmailOptions) Message {
	// Group plan items by day -> meal
	daySet := make(map[int]bool)
	for _, sl := range plan.Slots {
		daySet[sl.DayOfWeek] = true
	}
	for _, it := range plan.Items {
		daySet[it.DayOfWeek] = true
	}
	days := make([]int, 0, len(daySet))
	for d := range daySet {
		days = append(days, d)
	}
	sort.Ints(days)

	var textBuf strings.Builder
	title := strings.TrimSpace(plan.Title)
	if title == "" {
		title = "日常菜谱规划"
	}
	subject := fmt.Sprintf("菜谱分享：%s", title)
	if strings.TrimSpace(opts.SpaceName) != "" {
		subject = fmt.Sprintf("[%s] %s", strings.TrimSpace(opts.SpaceName), subject)
	}

	textBuf.WriteString(title + "\n")
	if opts.SpaceName != "" {
		textBuf.WriteString("空间：" + opts.SpaceName + "\n")
	}
	if opts.SenderName != "" {
		textBuf.WriteString("分享人：" + opts.SenderName + "\n")
	}
	if plan.StartDate != "" {
		textBuf.WriteString("起始日期：" + plan.StartDate + "\n")
	}
	if strings.TrimSpace(opts.Note) != "" {
		textBuf.WriteString("\n附言：" + strings.TrimSpace(opts.Note) + "\n")
	}
	textBuf.WriteString("\n=== 菜谱安排 ===\n")

	var scheduleHTML strings.Builder
	for _, d := range days {
		dayName := dayLabels[d]
		if dayName == "" {
			dayName = fmt.Sprintf("第%d天", d)
		}
		var mealRowsHTML strings.Builder
		var mealTextLines []string

		for _, m := range model.ValidMeals {
			var slotItems []model.PlanItem
			for _, it := range plan.Items {
				if it.DayOfWeek == d && it.MealType == m {
					slotItems = append(slotItems, it)
				}
			}
			if len(slotItems) == 0 {
				continue
			}
			mLabel := mealLabels[m]
			var dishNames []string
			var pillsHTML strings.Builder
			for _, it := range slotItems {
				dishNames = append(dishNames, it.DishName)
				dotColor := categoryDotColor(it.Category)
				pillsHTML.WriteString(fmt.Sprintf(
					`<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;border-radius:8px;background:#faf8f5;border:1px solid #e7e5e4;font-size:13px;color:#1c1917;font-weight:500;"><span style="display:inline-block;width:7px;height:7px;border-radius:50%%;background:%s;margin-right:6px;vertical-align:middle;"></span>%s</span>`,
					dotColor, html.EscapeString(it.DishName),
				))
			}
			mealTextLines = append(mealTextLines, fmt.Sprintf("  %s：%s", mLabel, strings.Join(dishNames, "、")))
			mealRowsHTML.WriteString(fmt.Sprintf(
				`<tr><td style="padding:5px 10px 5px 0;vertical-align:top;white-space:nowrap;width:48px;"><span style="display:inline-block;padding:2px 7px;border-radius:6px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:600;">%s</span></td><td style="padding:4px 0;vertical-align:top;">%s</td></tr>`,
				html.EscapeString(mLabel), pillsHTML.String(),
			))
		}

		if mealRowsHTML.Len() == 0 {
			continue
		}
		textBuf.WriteString(dayName + "\n" + strings.Join(mealTextLines, "\n") + "\n")
		scheduleHTML.WriteString(fmt.Sprintf(
			`<tr>
				<td style="padding:12px 14px;border-bottom:1px solid #f5f5f4;vertical-align:top;width:54px;font-weight:700;font-size:14px;color:#1c1917;white-space:nowrap;">%s</td>
				<td style="padding:8px 14px 8px 0;border-bottom:1px solid #f5f5f4;vertical-align:top;">
					<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%">%s</table>
				</td>
			</tr>`,
			html.EscapeString(dayName), mealRowsHTML.String(),
		))
	}

	// Grocery shopping list
	var groceryHTML strings.Builder
	if opts.IncludeGroceries && len(plan.Groceries) > 0 {
		var ingItems, seaItems []model.GroceryItem
		for _, g := range plan.Groceries {
			if g.Kind == model.KindSeasoning {
				if opts.IncludeSeasonings {
					seaItems = append(seaItems, g)
				}
			} else {
				ingItems = append(ingItems, g)
			}
		}

		if len(ingItems)+len(seaItems) > 0 {
			textBuf.WriteString("\n=== 采买清单 ===\n")
			renderGroup := func(label string, tagBg, tagColor string, list []model.GroceryItem) {
				if len(list) == 0 {
					return
				}
				textBuf.WriteString("【" + label + "】\n")
				groceryHTML.WriteString(fmt.Sprintf(
					`<div style="margin-top:14px;margin-bottom:6px;font-size:12px;font-weight:700;color:%s;">%s（%d 项）</div><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%" style="border:1px solid #f0ece6;border-radius:10px;overflow:hidden;">`,
					tagColor, html.EscapeString(label), len(list),
				))
				for _, g := range list {
					parts := make([]string, 0, len(g.Totals))
					for _, t := range g.Totals {
						parts = append(parts, service.FormatTotal(t))
					}
					amount := strings.Join(parts, " + ")
					mark := "[ ]"
					nameStyle := "color:#1c1917;font-weight:500;"
					if g.Checked {
						mark = "[x]"
						nameStyle = "color:#a8a29e;text-decoration:line-through;"
					}
					textBuf.WriteString(fmt.Sprintf("  %s %s：%s\n", mark, g.Name, amount))
					groceryHTML.WriteString(fmt.Sprintf(
						`<tr>
							<td style="padding:8px 12px;border-bottom:1px solid #f5f5f4;font-size:13px;%s">
								<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:%s;color:%s;font-size:10px;font-weight:600;margin-right:8px;">%s</span>%s
							</td>
							<td style="padding:8px 12px;border-bottom:1px solid #f5f5f4;font-size:13px;font-weight:600;color:#b45309;text-align:right;white-space:nowrap;">%s</td>
						</tr>`,
						nameStyle, tagBg, tagColor, html.EscapeString(shortKindLabel(g.Kind)), html.EscapeString(g.Name), html.EscapeString(amount),
					))
				}
				groceryHTML.WriteString(`</table>`)
			}

			renderGroup("食材", "#ecfdf5", "#047857", ingItems)
			renderGroup("调料", "#fffbeb", "#b45309", seaItems)
		}
	}

	planURL := ""
	if strings.TrimSpace(opts.SiteURL) != "" {
		planURL = strings.TrimRight(strings.TrimSpace(opts.SiteURL), "/") + fmt.Sprintf("/plans/%d", plan.ID)
		textBuf.WriteString("\n在线查看：" + planURL + "\n")
	}

	metaParts := make([]string, 0, 4)
	if plan.StartDate != "" {
		metaParts = append(metaParts, "起始 "+plan.StartDate)
	}
	metaParts = append(metaParts, fmt.Sprintf("%d 天 · %d 顿 · %d 道菜", len(days), len(plan.Slots), len(plan.Items)))
	if opts.SpaceName != "" {
		metaParts = append(metaParts, opts.SpaceName)
	}

	noteBlock := ""
	if strings.TrimSpace(opts.Note) != "" {
		noteBlock = fmt.Sprintf(
			`<div style="margin:0 0 18px;padding:12px 14px;background:#fffbeb;border-left:3px solid #d97706;border-radius:8px;font-size:13px;line-height:1.6;color:#78350f;">%s</div>`,
			strings.ReplaceAll(html.EscapeString(strings.TrimSpace(opts.Note)), "\n", "<br/>"),
		)
	}

	ctaBlock := ""
	if planURL != "" {
		escURL := html.EscapeString(planURL)
		ctaBlock = fmt.Sprintf(
			`<div style="text-align:center;margin-top:22px;"><a href="%s" style="display:inline-block;background:#d97706;color:#ffffff;text-decoration:none;padding:10px 22px;border-radius:10px;font-weight:600;font-size:14px;">在 MealCraft 中打开此菜谱</a></div>`,
			escURL,
		)
	}

	grocerySection := ""
	if groceryHTML.Len() > 0 {
		grocerySection = fmt.Sprintf(
			`<div style="margin-top:22px;">
				<h3 style="margin:0 0 6px;font-size:15px;color:#1c1917;">采买清单汇总</h3>
				%s
			</div>`,
			groceryHTML.String(),
		)
	}

	senderMeta := ""
	if strings.TrimSpace(opts.FooterText) != "" {
		senderMeta = html.EscapeString(strings.TrimSpace(opts.FooterText))
	} else if strings.TrimSpace(opts.SenderName) != "" {
		senderMeta = fmt.Sprintf(`由 %s 通过 MealCraft 分享`, html.EscapeString(opts.SenderName))
	} else {
		senderMeta = "由 MealCraft 生成并分享"
	}

	headerLabel := strings.TrimSpace(opts.HeaderLabel)
	if headerLabel == "" {
		headerLabel = "MEALCRAFT · 日常菜谱分享"
	}
	if strings.TrimSpace(opts.Subject) != "" {
		subject = strings.TrimSpace(opts.Subject)
	}

	body := fmt.Sprintf(`<!doctype html>
<html><body style="margin:0;padding:20px;background:#faf8f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#292524;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;overflow:hidden;">
    <div style="background:#d97706;padding:20px 24px;color:#ffffff;">
      <div style="font-size:12px;opacity:0.9;letter-spacing:0.4px;">%s</div>
      <div style="font-size:21px;font-weight:700;margin-top:4px;">%s</div>
      <div style="font-size:12px;opacity:0.92;margin-top:4px;">%s</div>
    </div>
    <div style="padding:22px 24px;">
      %s
      <h3 style="margin:0 0 10px;font-size:15px;color:#1c1917;">菜谱一览</h3>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%%" style="border:1px solid #f0ece6;border-radius:12px;overflow:hidden;">
        %s
      </table>
      %s
      %s
      <div style="margin-top:24px;padding-top:14px;border-top:1px solid #f5f5f4;font-size:11px;color:#a8a29e;text-align:center;">
        %s
      </div>
    </div>
  </div>
</body></html>`,
		html.EscapeString(headerLabel),
		html.EscapeString(title),
		html.EscapeString(strings.Join(metaParts, " · ")),
		noteBlock,
		scheduleHTML.String(),
		grocerySection,
		ctaBlock,
		senderMeta,
	)

	return Message{
		To:      opts.Recipients,
		Subject: subject,
		Text:    textBuf.String(),
		HTML:    body,
	}
}

func categoryDotColor(cat string) string {
	switch cat {
	case "荤菜":
		return "#f43f5e"
	case "素菜":
		return "#10b981"
	case "半荤半素":
		return "#f59e0b"
	case "汤羹":
		return "#0ea5e9"
	case "主食":
		return "#fb923c"
	case "凉菜":
		return "#14b8a6"
	case "早餐":
		return "#eab308"
	default:
		return "#a8a29e"
	}
}

func shortKindLabel(kind string) string {
	if kind == model.KindSeasoning {
		return "料"
	}
	return "菜"
}
