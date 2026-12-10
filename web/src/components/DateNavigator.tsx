import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { api } from '../api/client'
import { useHorizontalSwipe } from '../hooks/useSwipe'
import { useSlideDirection } from '../hooks/useSlideDirection'
import {
  WEEKDAY_SHORT,
  addDays,
  addMonths,
  endOfMonth,
  getMonthGrid,
  getTodayString,
  getWeekDates,
  parseYMD,
  startOfMonth,
  startOfWeek,
} from '../utils/date'

const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日']

/** Slide direction for an animated change: +1 moves forward in time, -1 backwards. */
export type SlideDir = 1 | -1 | 0

export function slideClass(dir: SlideDir) {
  return dir > 0 ? 'animate-slide-next' : dir < 0 ? 'animate-slide-prev' : ''
}

function RecordDots({ count, active }: { count: number; active: boolean }) {
  const n = Math.min(count, 4)
  return (
    <span className="flex items-center justify-center gap-[3px] h-1.5">
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className={`w-1 h-1 rounded-full transition-colors ${active ? 'bg-white/90' : 'bg-brand-400'}`}
        />
      ))}
    </span>
  )
}

/**
 * Week strip with a sliding selection pill, swipe-to-change-week on touch,
 * and a month calendar sheet for jumping further.
 */
export function DateNavigator({
  selectedDate,
  counts,
  spaceId,
  onChange,
}: {
  selectedDate: string
  counts: Record<string, number>
  spaceId?: number
  onChange: (date: string) => void
}) {
  const today = getTodayString()
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate])
  const weekStart = weekDates[0]
  const selectedIndex = weekDates.indexOf(selectedDate)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [dragX, setDragX] = useState(0)

  const weekDir = useSlideDirection(weekStart)

  const swipe = useHorizontalSwipe({
    onSwipeLeft: () => onChange(addDays(selectedDate, 7)),
    onSwipeRight: () => onChange(addDays(selectedDate, -7)),
    onDrag: setDragX,
  })

  const d = parseYMD(selectedDate)
  const monthLabel = `${d.getFullYear()}年${d.getMonth() + 1}月`
  const thisWeek = startOfWeek(today) === weekStart

  return (
    <div className="card p-2 sm:p-2.5 select-none">
      <div className="flex items-center justify-between gap-2 pl-1 pr-0.5 pb-1.5">
        <button
          type="button"
          onClick={() => setCalendarOpen(true)}
          className="inline-flex items-center gap-1 h-8 pl-2 pr-1.5 -ml-1 rounded-lg text-[15px] font-bold text-stone-900 hover:bg-stone-100 transition cursor-pointer tabular-nums"
          aria-label="打开月历选择日期"
        >
          {monthLabel}
          <ChevronDown className="w-4 h-4 text-stone-400" />
        </button>
        <div className="flex items-center gap-1">
          {selectedDate !== today && (
            <button
              type="button"
              onClick={() => onChange(today)}
              className="h-7 px-2.5 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold hover:bg-brand-100 transition cursor-pointer animate-pop-in"
            >
              {thisWeek ? '回到今天' : '回本周'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange(addDays(selectedDate, -7))}
            title="上一周"
            aria-label="上一周"
            className="btn-icon w-8 h-8"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChange(addDays(selectedDate, 7))}
            title="下一周"
            aria-label="下一周"
            className="btn-icon w-8 h-8"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="overflow-hidden touch-pan-y" {...swipe}>
        <div
          key={weekStart}
          className={`relative grid grid-cols-7 ${slideClass(weekDir)}`}
          style={{
            transform: dragX ? `translateX(${dragX}px)` : undefined,
            transition: dragX ? 'none' : 'transform 0.25s ease-out',
          }}
        >
          {/* Sliding selection pill */}
          {selectedIndex >= 0 && (
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-[calc(100%/7)] p-0.5 transition-transform duration-300 ease-[cubic-bezier(0.22,0.8,0.24,1)]"
              style={{ transform: `translateX(${selectedIndex * 100}%)` }}
            >
              <span className="block w-full h-full rounded-2xl bg-gradient-to-b from-brand-500 to-brand-600 shadow-[var(--shadow-brand)]" />
            </span>
          )}
          {weekDates.map((dStr) => {
            const dt = parseYMD(dStr)
            const active = dStr === selectedDate
            const isDayToday = dStr === today
            const isFuture = dStr > today
            return (
              <button
                key={dStr}
                type="button"
                onClick={() => onChange(dStr)}
                aria-pressed={active}
                aria-label={`${dt.getMonth() + 1}月${dt.getDate()}日`}
                className={`relative z-10 h-[62px] rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors duration-200 cursor-pointer ${
                  active ? 'text-white' : 'hover:bg-stone-100/80 active:bg-stone-100'
                }`}
              >
                <span
                  className={`text-[11px] leading-none transition-colors ${
                    active
                      ? 'text-white/85'
                      : isDayToday
                      ? 'text-brand-600 font-semibold'
                      : 'text-stone-400'
                  }`}
                >
                  {isDayToday ? '今天' : `周${WEEKDAY_SHORT[dt.getDay()]}`}
                </span>
                <span
                  className={`text-[17px] font-bold leading-none tabular-nums transition-colors ${
                    active ? '' : isDayToday ? 'text-brand-600' : isFuture ? 'text-stone-400' : 'text-stone-800'
                  }`}
                >
                  {dt.getDate()}
                </span>
                <RecordDots count={counts[dStr] || 0} active={active} />
              </button>
            )
          })}
        </div>
      </div>

      {calendarOpen && (
        <MonthCalendarSheet
          selectedDate={selectedDate}
          spaceId={spaceId}
          onClose={() => setCalendarOpen(false)}
          onPick={(date) => {
            setCalendarOpen(false)
            onChange(date)
          }}
        />
      )}
    </div>
  )
}

/** Month grid with a warm heat tint per day based on how many meals were logged. */
export function MonthCalendarSheet({
  selectedDate,
  spaceId,
  onClose,
  onPick,
}: {
  selectedDate: string
  spaceId?: number
  onClose: () => void
  onPick: (date: string) => void
}) {
  const today = getTodayString()
  const [month, setMonth] = useState(startOfMonth(selectedDate))
  const dir = useSlideDirection(month)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [dragX, setDragX] = useState(0)
  const cache = useRef(new Map<string, Record<string, number>>())

  useEffect(() => {
    const key = `${spaceId}:${month}`
    const cached = cache.current.get(key)
    if (cached) {
      setCounts(cached)
      return
    }
    let alive = true
    api
      .listMealLogs({ date: month, count_from: month, count_to: endOfMonth(month) })
      .then((res) => {
        const c = res.counts || {}
        cache.current.set(key, c)
        if (alive) setCounts(c)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [month, spaceId])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function go(delta: 1 | -1) {
    setMonth((m) => addMonths(m, delta))
  }

  const swipe = useHorizontalSwipe({ onSwipeLeft: () => go(1), onSwipeRight: () => go(-1), onDrag: setDragX })
  const grid = useMemo(() => getMonthGrid(month), [month])
  const m = parseYMD(month)
  const monthPrefix = month.slice(0, 7)
  const monthTotal = Object.entries(counts)
    .filter(([k]) => k.startsWith(monthPrefix))
    .reduce((a, [, v]) => a + v, 0)
  const daysRecorded = Object.keys(counts).filter((k) => k.startsWith(monthPrefix) && counts[k] > 0).length

  return (
    <div className="overlay" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="sheet sm:max-w-sm pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 select-none"
        role="dialog"
        aria-label="选择日期"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-4 pt-3 sm:pt-4 pb-2">
          <div>
            <div className="text-lg font-bold text-stone-900 tabular-nums">
              {m.getFullYear()}年{m.getMonth() + 1}月
            </div>
            <div className="text-xs text-stone-400 mt-0.5 tabular-nums">
              {monthTotal > 0 ? `${daysRecorded} 天有记录 · 共 ${monthTotal} 条` : '这个月还没有记录'}
            </div>
          </div>
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={() => go(-1)} className="btn-icon" aria-label="上个月">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => go(1)} className="btn-icon" aria-label="下个月">
              <ChevronRight className="w-5 h-5" />
            </button>
            <button type="button" onClick={onClose} className="btn-icon -mr-1" aria-label="关闭">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-3">
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-stone-400 pb-1">
            {WEEK_HEAD.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="overflow-hidden touch-pan-y" {...swipe}>
            <div
              key={month}
              className={`grid grid-cols-7 gap-y-1 ${slideClass(dir)}`}
              style={{
                transform: dragX ? `translateX(${dragX}px)` : undefined,
                transition: dragX ? 'none' : 'transform 0.25s ease-out',
              }}
            >
              {grid.map((dStr) => {
                const inMonth = dStr.startsWith(monthPrefix)
                const active = dStr === selectedDate
                const isDayToday = dStr === today
                const c = counts[dStr] || 0
                const heat =
                  c >= 4 ? 'bg-brand-200/80' : c >= 2 ? 'bg-brand-100' : c >= 1 ? 'bg-brand-50' : ''
                return (
                  <button
                    key={dStr}
                    type="button"
                    onClick={() => onPick(dStr)}
                    className={`relative mx-auto w-11 h-11 rounded-full flex flex-col items-center justify-center text-sm tabular-nums transition cursor-pointer ${
                      active
                        ? 'bg-brand-600 text-white font-bold shadow-[var(--shadow-brand)]'
                        : `${heat} ${
                            inMonth ? 'text-stone-800 hover:ring-2 hover:ring-brand-200' : 'text-stone-300'
                          } ${isDayToday ? 'ring-2 ring-brand-400 font-bold text-brand-700' : ''}`
                    }`}
                  >
                    {parseYMD(dStr).getDate()}
                    {c > 0 && !active && inMonth && (
                      <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-brand-500" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
            <span className="w-3 h-3 rounded-full bg-brand-50 ring-1 ring-brand-100" />
            <span className="w-3 h-3 rounded-full bg-brand-100" />
            <span className="w-3 h-3 rounded-full bg-brand-200/80" />
            记录越多颜色越暖
          </span>
          <button type="button" onClick={() => onPick(today)} className="btn btn-sm btn-soft">
            <CalendarDays className="w-3.5 h-3.5" />
            今天
          </button>
        </div>
      </div>
    </div>
  )
}
