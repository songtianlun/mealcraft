/** Local-date helpers. All dates are plain `YYYY-MM-DD` strings in the browser's timezone. */

export const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六']

export function formatDateYMD(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function getTodayString(): string {
  return formatDateYMD(new Date())
}

export function parseYMD(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function addDays(ymd: string, delta: number): string {
  const d = parseYMD(ymd)
  d.setDate(d.getDate() + delta)
  return formatDateYMD(d)
}

/** Shifts by whole months, clamping the day so 31 Jan + 1 month lands on 28/29 Feb. */
export function addMonths(ymd: string, delta: number): string {
  const d = parseYMD(ymd)
  const target = new Date(d.getFullYear(), d.getMonth() + delta, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d.getDate(), lastDay))
  return formatDateYMD(target)
}

/** Monday of the week containing ymd. */
export function startOfWeek(ymd: string): string {
  const d = parseYMD(ymd)
  const dow = d.getDay()
  return addDays(ymd, dow === 0 ? -6 : 1 - dow)
}

export function getWeekDates(ymd: string): string[] {
  const mon = startOfWeek(ymd)
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i))
}

export function startOfMonth(ymd: string): string {
  return ymd.slice(0, 8) + '01'
}

export function endOfMonth(ymd: string): string {
  const d = parseYMD(ymd)
  return formatDateYMD(new Date(d.getFullYear(), d.getMonth() + 1, 0))
}

/** 6×7 grid of dates (Monday first) that covers the month containing ymd. */
export function getMonthGrid(ymd: string): string[] {
  const first = startOfWeek(startOfMonth(ymd))
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseYMD(a).getTime() - parseYMD(b).getTime()) / 86400000)
}

export function weekdayLabel(ymd: string): string {
  return `周${WEEKDAY_SHORT[parseYMD(ymd).getDay()]}`
}

/** "12月10日 周四" */
export function formatMonthDayWeek(ymd: string): string {
  const d = parseYMD(ymd)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdayLabel(ymd)}`
}

/** Friendly relative label for nearby days, otherwise null. */
export function relativeDayLabel(ymd: string, today = getTodayString()): string | null {
  const diff = diffDays(ymd, today)
  if (diff === 0) return '今天'
  if (diff === -1) return '昨天'
  if (diff === -2) return '前天'
  if (diff === 1) return '明天'
  return null
}

/** Compact timestamp for audit info: "今天 19:20" / "12月8日 08:05" / "2025年3月2日". */
export function formatStamp(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  const ymd = formatDateYMD(t)
  const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  const rel = relativeDayLabel(ymd)
  if (rel) return `${rel} ${hm}`
  if (t.getFullYear() === new Date().getFullYear()) return `${t.getMonth() + 1}月${t.getDate()}日 ${hm}`
  return `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日`
}

export function formatFullStamp(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  return t.toLocaleString('zh-CN', { hour12: false })
}

/** "12月10日", with the year when it isn't the current one. */
export function formatDay(ymd: string): string {
  const d = parseYMD(ymd)
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}年`
  return `${year}${d.getMonth() + 1}月${d.getDate()}日`
}

/** How long ago a day was: "今天" / "昨天" / "12 天前" / "3 个月前" / "2 年前". */
export function agoLabel(ymd: string, today = getTodayString()): string {
  const near = relativeDayLabel(ymd, today)
  if (near) return near
  const days = diffDays(today, ymd)
  if (days < 0) return formatDay(ymd)
  if (days < 60) return `${days} 天前`
  if (days < 365) return `${Math.floor(days / 30)} 个月前`
  return `${Math.floor(days / 365)} 年前`
}
