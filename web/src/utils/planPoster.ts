import {
  ALL_MEALS,
  DAY_LABELS,
  MEAL_LABELS,
  formatQty,
  isTakeout,
  type GroceryItem,
  type MealPlan,
  type MealType,
  type PlanItem,
} from '../types'

export type PosterTheme = 'coral' | 'minimal' | 'dark'

export interface PosterOptions {
  spaceName?: string
  includeGroceries: boolean
  includeSeasonings: boolean
  theme: PosterTheme
}

interface Palette {
  outerBg: string
  cardBg: string
  cardBorder: string
  accentStart: string
  accentEnd: string
  title: string
  subtitle: string
  muted: string
  divider: string
  dayBg: string
  dayText: string
  dishBg: string
  dishBorder: string
  dishText: string
  chipBg: string
  chipText: string
  qtyText: string
  checkBorder: string
  checkFill: string
  sectionBg: string
}

const PALETTES: Record<PosterTheme, Palette> = {
  coral: {
    outerBg: '#FBEFEA',
    cardBg: '#FFFFFF',
    cardBorder: '#F1DED7',
    accentStart: '#F9916C',
    accentEnd: '#CC5230',
    title: '#1A1716',
    subtitle: '#544E4B',
    muted: '#8C8481',
    divider: '#F1EBE9',
    dayBg: '#FFE9DD',
    dayText: '#883820',
    dishBg: '#FCF9F8',
    dishBorder: '#EBE3E0',
    dishText: '#292523',
    chipBg: '#F7F1EF',
    chipText: '#544E4B',
    qtyText: '#CC5230',
    checkBorder: '#D8CECA',
    checkFill: '#CC5230',
    sectionBg: '#FDFBFA',
  },
  minimal: {
    outerBg: '#F4F4F5',
    cardBg: '#FFFFFF',
    cardBorder: '#E4E4E7',
    accentStart: '#18181B',
    accentEnd: '#52525B',
    title: '#09090B',
    subtitle: '#52525B',
    muted: '#A1A1AA',
    divider: '#F0F0F2',
    dayBg: '#F4F4F5',
    dayText: '#18181B',
    dishBg: '#FAFAFA',
    dishBorder: '#E4E4E7',
    dishText: '#18181B',
    chipBg: '#F4F4F5',
    chipText: '#52525B',
    qtyText: '#18181B',
    checkBorder: '#D4D4D8',
    checkFill: '#18181B',
    sectionBg: '#FAFAFA',
  },
  dark: {
    outerBg: '#131110',
    cardBg: '#1C1918',
    cardBorder: '#342E2C',
    accentStart: '#F9916C',
    accentEnd: '#D65F3D',
    title: '#F4F1F0',
    subtitle: '#BEB6B2',
    muted: '#8F8682',
    divider: '#2B2624',
    dayBg: '#3C261C',
    dayText: '#FFB799',
    dishBg: '#262120',
    dishBorder: '#383230',
    dishText: '#EDE8E6',
    chipBg: '#2B2624',
    chipText: '#BEB6B2',
    qtyText: '#FFB799',
    checkBorder: '#504844',
    checkFill: '#D65F3D',
    sectionBg: '#201D1C',
  },
}

const CAT_COLORS: Record<string, string> = {
  荤菜: '#F43F5E',
  素菜: '#10B981',
  半荤半素: '#F59E0B',
  汤羹: '#0EA5E9',
  主食: '#FB923C',
  凉菜: '#14B8A6',
  早餐: '#818CF8',
  其他: '#A8A29E',
}

const MEAL_STYLE: Record<MealType, { bg: string; text: string }> = {
  breakfast: { bg: '#FEF3C7', text: '#B45309' },
  lunch: { bg: '#FFEDD5', text: '#C2410C' },
  dinner: { bg: '#E0E7FF', text: '#3730A3' },
  snack: { bg: '#F5F5F4', text: '#57534E' },
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'

interface DayGroup {
  day: number
  meals: { meal: MealType; items: PlanItem[] }[]
}

function groupPlanByDay(plan: MealPlan): DayGroup[] {
  const daySet = new Set<number>()
  plan.slots.forEach((s) => daySet.add(s.day_of_week))
  plan.items.forEach((it) => daySet.add(it.day_of_week))

  return Array.from(daySet)
    .sort((a, b) => a - b)
    .map((day) => {
      const meals = ALL_MEALS.map((meal) => ({
        meal,
        items: plan.items.filter((i) => i.day_of_week === day && i.meal_type === meal),
      })).filter((m) => m.items.length > 0)
      return { day, meals }
    })
    .filter((d) => d.meals.length > 0)
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let out = text
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
    out = out.slice(0, -1)
  }
  return out + '…'
}

interface PillLayout {
  item: PlanItem
  x: number
  y: number
  w: number
  h: number
  label: string
}

function layoutDishPills(
  ctx: CanvasRenderingContext2D,
  items: PlanItem[],
  maxWidth: number
): { pills: PillLayout[]; totalHeight: number } {
  ctx.font = `500 15px ${FONT_STACK}`
  const pillH = 34
  const gapX = 10
  const gapY = 8
  let curX = 0
  let curY = 0
  const pills: PillLayout[] = []

  for (const item of items) {
    const suffix = item.servings !== 1 ? ` ×${item.servings}` : ''
    const label = `${item.dish_name}${isTakeout(item) ? '（外卖）' : ''}${suffix}`
    const textW = ctx.measureText(label).width
    const w = Math.min(maxWidth, Math.ceil(textW + 34)) // dot + padding
    if (curX > 0 && curX + w > maxWidth) {
      curX = 0
      curY += pillH + gapY
    }
    pills.push({ item, x: curX, y: curY, w, h: pillH, label })
    curX += w + gapX
  }

  return { pills, totalHeight: pills.length > 0 ? curY + pillH : 0 }
}

/**
 * Renders a high-resolution (2x Retina) PNG poster of a meal plan and optional grocery summary.
 */
export async function renderPlanPosterBlob(
  plan: MealPlan,
  options: PosterOptions
): Promise<{ blob: Blob; width: number; height: number }> {
  const p = PALETTES[options.theme]
  const width = 920
  const outerPad = 36
  const cardX = outerPad
  const cardW = width - outerPad * 2
  const innerPad = 36
  const contentX = cardX + innerPad
  const contentW = cardW - innerPad * 2
  const dpr = 2

  const days = groupPlanByDay(plan)
  const groceries = plan.groceries || []
  const ingredients = groceries.filter((g) => g.kind === 'ingredient')
  const seasonings = options.includeSeasonings
    ? groceries.filter((g) => g.kind === 'seasoning')
    : []
  const showGrocerySection =
    options.includeGroceries && (ingredients.length > 0 || seasonings.length > 0)

  // Measurement canvas
  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')!

  const dayGutterW = 78
  const mealTagW = 58
  const dishAreaW = contentW - dayGutterW - mealTagW - 24

  // Pre-compute day heights
  const dayLayouts = days.map((d) => {
    const mealLayouts = d.meals.map((m) => {
      const laid = layoutDishPills(mctx, m.items, dishAreaW)
      return { meal: m.meal, pills: laid.pills, height: Math.max(34, laid.totalHeight) }
    })
    const mealsTotalH =
      mealLayouts.reduce((sum, ml) => sum + ml.height, 0) +
      Math.max(0, mealLayouts.length - 1) * 12
    const rowH = Math.max(54, mealsTotalH + 24)
    return { day: d.day, mealLayouts, rowH }
  })

  // Calculate total vertical height accurately
  const headerH = 148
  const menuSectionHeaderH = 44
  const menuBodyH = dayLayouts.reduce((s, d) => s + d.rowH, 0)

  let grocerySectionH = 0
  const groceryRowH = 34
  const hasBothGroceryCols = ingredients.length > 0 && seasonings.length > 0
  if (showGrocerySection) {
    const colRows = hasBothGroceryCols
      ? Math.max(ingredients.length, seasonings.length)
      : Math.ceil((ingredients.length + seasonings.length) / 2)
    grocerySectionH = 28 + 46 + 32 + colRows * groceryRowH + 28
  }

  const footerH = 66
  const cardH = 8 + headerH + menuSectionHeaderH + menuBodyH + grocerySectionH + footerH
  const totalHeight = outerPad * 2 + cardH

  // Create actual high-DPI canvas
  const canvas = document.createElement('canvas')
  canvas.width = width * dpr
  canvas.height = totalHeight * dpr
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)

  // 1. Outer background
  ctx.fillStyle = p.outerBg
  ctx.fillRect(0, 0, width, totalHeight)

  // 2. Main card with soft shadow
  ctx.save()
  ctx.shadowColor = options.theme === 'dark' ? 'rgba(0,0,0,0.45)' : 'rgba(28,25,23,0.08)'
  ctx.shadowBlur = 28
  ctx.shadowOffsetY = 10
  drawRoundedRect(ctx, cardX, outerPad, cardW, cardH, 24)
  ctx.fillStyle = p.cardBg
  ctx.fill()
  ctx.restore()

  // Card border
  drawRoundedRect(ctx, cardX, outerPad, cardW, cardH, 24)
  ctx.strokeStyle = p.cardBorder
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Clip inside card for clean top gradient bar
  ctx.save()
  drawRoundedRect(ctx, cardX, outerPad, cardW, cardH, 24)
  ctx.clip()
  const grad = ctx.createLinearGradient(cardX, outerPad, cardX + cardW, outerPad)
  grad.addColorStop(0, p.accentStart)
  grad.addColorStop(1, p.accentEnd)
  ctx.fillStyle = grad
  ctx.fillRect(cardX, outerPad, cardW, 8)
  ctx.restore()

  let y = outerPad + 8

  // 3. Header Section
  const headerTop = y + 28
  // Brand & space pill
  ctx.font = `700 12px ${FONT_STACK}`
  ctx.fillStyle = p.accentStart
  ctx.fillText('MEALCRAFT · 日常菜谱', contentX, headerTop + 12)

  if (options.spaceName) {
    const brandW = ctx.measureText('MEALCRAFT · 日常菜谱').width
    ctx.font = `600 12px ${FONT_STACK}`
    const spLabel = options.spaceName
    const spW = ctx.measureText(spLabel).width + 18
    drawRoundedRect(ctx, contentX + brandW + 12, headerTop - 2, spW, 22, 11)
    ctx.fillStyle = p.chipBg
    ctx.fill()
    ctx.fillStyle = p.chipText
    ctx.fillText(spLabel, contentX + brandW + 21, headerTop + 13)
  }

  // Title
  ctx.font = `800 30px ${FONT_STACK}`
  ctx.fillStyle = p.title
  const titleText = truncateText(ctx, plan.title, contentW - 230)
  ctx.fillText(titleText, contentX, headerTop + 56)

  // Subtitle metadata
  ctx.font = `500 14px ${FONT_STACK}`
  ctx.fillStyle = p.subtitle
  const metaParts = [
    plan.start_date ? `起始 ${plan.start_date}` : '',
    `${days.length} 天`,
    `${plan.slots.length} 顿饭`,
    `${plan.items.length} 道菜`,
    plan.status === 'confirmed' ? '已确认' : '草稿预览',
  ].filter(Boolean)
  ctx.fillText(metaParts.join('  ·  '), contentX, headerTop + 86)

  // Mini 7-day coverage strip on top right
  const activeDaySet = new Set(days.map((d) => d.day))
  const shortDays = ['一', '二', '三', '四', '五', '六', '日']
  const boxSize = 26
  const boxGap = 5
  const stripW = shortDays.length * boxSize + (shortDays.length - 1) * boxGap
  const stripX = contentX + contentW - stripW
  const stripY = headerTop + 30
  shortDays.forEach((lbl, idx) => {
    const bx = stripX + idx * (boxSize + boxGap)
    const on = activeDaySet.has(idx + 1)
    drawRoundedRect(ctx, bx, stripY, boxSize, boxSize, 7)
    ctx.fillStyle = on ? p.accentStart : p.chipBg
    ctx.fill()
    ctx.font = `700 12px ${FONT_STACK}`
    ctx.fillStyle = on ? '#FFFFFF' : p.muted
    const tw = ctx.measureText(lbl).width
    ctx.fillText(lbl, bx + (boxSize - tw) / 2, stripY + 17)
  })

  y += headerH

  // Divider under header
  ctx.fillStyle = p.divider
  ctx.fillRect(contentX, y, contentW, 1)

  // 4. Section 1: Daily Menu
  ctx.font = `700 16px ${FONT_STACK}`
  ctx.fillStyle = p.title
  ctx.fillText('每日菜谱安排', contentX, y + 30)

  // Category legend on right
  const legendItems = [
    { label: '荤', color: CAT_COLORS['荤菜'] },
    { label: '素', color: CAT_COLORS['素菜'] },
    { label: '半荤', color: CAT_COLORS['半荤半素'] },
    { label: '汤', color: CAT_COLORS['汤羹'] },
  ]
  ctx.font = `500 12px ${FONT_STACK}`
  let legX = contentX + contentW
  for (let i = legendItems.length - 1; i >= 0; i--) {
    const li = legendItems[i]
    const lw = ctx.measureText(li.label).width
    legX -= lw
    ctx.fillStyle = p.muted
    ctx.fillText(li.label, legX, y + 29)
    legX -= 13
    ctx.beginPath()
    ctx.arc(legX + 4, y + 25, 4, 0, Math.PI * 2)
    ctx.fillStyle = li.color
    ctx.fill()
    legX -= 12
  }

  y += menuSectionHeaderH

  // Draw day rows
  for (let di = 0; di < dayLayouts.length; di++) {
    const dl = dayLayouts[di]
    if (di > 0) {
      ctx.fillStyle = p.divider
      ctx.fillRect(contentX, y, contentW, 1)
    }

    // Left day badge
    const badgeW = 58
    const badgeH = 30
    const badgeY = y + 14
    drawRoundedRect(ctx, contentX, badgeY, badgeW, badgeH, 9)
    ctx.fillStyle = p.dayBg
    ctx.fill()
    ctx.font = `700 14px ${FONT_STACK}`
    ctx.fillStyle = p.dayText
    const dayTxt = DAY_LABELS[dl.day]
    const dw = ctx.measureText(dayTxt).width
    ctx.fillText(dayTxt, contentX + (badgeW - dw) / 2, badgeY + 20)

    // Meal slots
    let mealY = y + 12
    for (const ml of dl.mealLayouts) {
      const mealX = contentX + dayGutterW
      const mStyle =
        options.theme === 'dark'
          ? { bg: p.chipBg, text: p.subtitle }
          : MEAL_STYLE[ml.meal]
      drawRoundedRect(ctx, mealX, mealY + 3, 46, 26, 7)
      ctx.fillStyle = mStyle.bg
      ctx.fill()
      ctx.font = `600 12px ${FONT_STACK}`
      ctx.fillStyle = mStyle.text
      const mLbl = MEAL_LABELS[ml.meal]
      const mw = ctx.measureText(mLbl).width
      ctx.fillText(mLbl, mealX + (46 - mw) / 2, mealY + 20)

      // Dish pills
      const dishesStartX = mealX + mealTagW
      for (const pill of ml.pills) {
        const px = dishesStartX + pill.x
        const py = mealY + pill.y
        drawRoundedRect(ctx, px, py, pill.w, pill.h, 10)
        ctx.fillStyle = p.dishBg
        ctx.fill()
        ctx.strokeStyle = p.dishBorder
        ctx.lineWidth = 1
        ctx.stroke()

        // Category dot
        ctx.beginPath()
        ctx.arc(px + 13, py + pill.h / 2, 4, 0, Math.PI * 2)
        ctx.fillStyle = CAT_COLORS[pill.item.category] || '#A8A29E'
        ctx.fill()

        // Dish name
        ctx.font = `500 15px ${FONT_STACK}`
        ctx.fillStyle = p.dishText
        const clipped = truncateText(ctx, pill.label, pill.w - 30)
        ctx.fillText(clipped, px + 24, py + 22)
      }

      mealY += ml.height + 12
    }

    y += dl.rowH
  }

  // 5. Section 2: Aggregated Grocery List (optional)
  if (showGrocerySection) {
    y += 14
    const secTop = y
    const secH = grocerySectionH - 14
    drawRoundedRect(ctx, contentX, secTop, contentW, secH, 16)
    ctx.fillStyle = p.sectionBg
    ctx.fill()
    ctx.strokeStyle = p.divider
    ctx.lineWidth = 1
    ctx.stroke()

    const gx = contentX + 24
    const gw = contentW - 48
    let gy = secTop + 34

    ctx.font = `700 16px ${FONT_STACK}`
    ctx.fillStyle = p.title
    ctx.fillText('一次性采买清单', gx, gy)

    const totalItems = ingredients.length + seasonings.length
    ctx.font = `600 12px ${FONT_STACK}`
    const badgeStr = `共 ${totalItems} 项`
    const bw = ctx.measureText(badgeStr).width + 18
    drawRoundedRect(ctx, gx + 124, gy - 15, bw, 22, 11)
    ctx.fillStyle = p.dayBg
    ctx.fill()
    ctx.fillStyle = p.dayText
    ctx.fillText(badgeStr, gx + 133, gy)

    gy += 26
    const colGap = 32
    const colW = (gw - colGap) / 2

    const drawGroceryColumn = (title: string, list: GroceryItem[], colX: number, startY: number) => {
      let cy = startY
      if (title) {
        ctx.font = `700 13px ${FONT_STACK}`
        ctx.fillStyle = p.subtitle
        ctx.fillText(title, colX, cy)
        cy += 22
      }
      for (const item of list) {
        // Checkbox icon
        drawRoundedRect(ctx, colX, cy - 12, 15, 15, 4)
        if (item.checked) {
          ctx.fillStyle = p.checkFill
          ctx.fill()
          ctx.strokeStyle = '#FFFFFF'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(colX + 3.5, cy - 4.5)
          ctx.lineTo(colX + 6.5, cy - 1.5)
          ctx.lineTo(colX + 11.5, cy - 8)
          ctx.stroke()
        } else {
          ctx.strokeStyle = p.checkBorder
          ctx.lineWidth = 1.5
          ctx.stroke()
        }

        const qtyText = item.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
        ctx.font = `600 14px ${FONT_STACK}`
        const qtyW = ctx.measureText(qtyText).width

        ctx.font = `500 14px ${FONT_STACK}`
        ctx.fillStyle = item.checked ? p.muted : p.dishText
        const maxNameW = Math.max(60, colW - 26 - qtyW - 18)
        const nameTxt = truncateText(ctx, item.name, maxNameW)
        const nameW = ctx.measureText(nameTxt).width
        ctx.fillText(nameTxt, colX + 24, cy)

        // Subtle dotted leader
        const dotStart = colX + 24 + nameW + 8
        const dotEnd = colX + colW - qtyW - 8
        if (dotEnd > dotStart + 10) {
          ctx.save()
          ctx.strokeStyle = p.divider
          ctx.lineWidth = 1
          ctx.setLineDash([2, 4])
          ctx.beginPath()
          ctx.moveTo(dotStart, cy - 4)
          ctx.lineTo(dotEnd, cy - 4)
          ctx.stroke()
          ctx.restore()
        }

        // Right-aligned total
        ctx.font = `600 14px ${FONT_STACK}`
        ctx.fillStyle = item.checked ? p.muted : p.qtyText
        ctx.fillText(qtyText, colX + colW - qtyW, cy)

        cy += groceryRowH
      }
    }

    if (hasBothGroceryCols) {
      drawGroceryColumn(`食材 (${ingredients.length})`, ingredients, gx, gy + 12)
      drawGroceryColumn(`调料 (${seasonings.length})`, seasonings, gx + colW + colGap, gy + 12)
    } else {
      const merged = ingredients.length > 0 ? ingredients : seasonings
      const half = Math.ceil(merged.length / 2)
      const heading = ingredients.length > 0 ? `食材 (${ingredients.length})` : `调料 (${seasonings.length})`
      drawGroceryColumn(heading, merged.slice(0, half), gx, gy + 12)
      drawGroceryColumn(' ', merged.slice(half), gx + colW + colGap, gy + 12)
    }

    y = secTop + secH
  }

  // 6. Footer
  const footerY = outerPad + cardH - 26
  ctx.fillStyle = p.divider
  ctx.fillRect(contentX, footerY - 26, contentW, 1)

  ctx.font = `500 12px ${FONT_STACK}`
  ctx.fillStyle = p.muted
  ctx.fillText('MealCraft · 一周三餐，从容采买', contentX, footerY)

  const todayStr = new Date().toISOString().slice(0, 10)
  const rightMeta = `${todayStr}  ·  ${window.location.host}`
  const rw = ctx.measureText(rightMeta).width
  ctx.fillText(rightMeta, contentX + contentW - rw, footerY)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b)
      else reject(new Error('生成 PNG 图片失败'))
    }, 'image/png')
  })

  return { blob, width: width * dpr, height: totalHeight * dpr }
}
