import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, BookmarkPlus, Camera, CalendarDays, Clock, Edit3, List, Plus, Trash2 } from 'lucide-react'
import { api } from '../api/client'
import { DateNavigator, slideClass } from '../components/DateNavigator'
import { MealLogDishesModal } from '../components/MealLogDishesModal'
import { MealLogModal } from '../components/MealLogModal'
import { DinerTag, LogAttribution } from '../components/MemberAvatar'
import { PhotoLightbox } from '../components/PhotoLightbox'
import { Callout, Fab, LoadingBlock } from '../components/ui'
import { useSlideDirection } from '../hooks/useSlideDirection'
import { useHorizontalSwipe } from '../hooks/useSwipe'
import {
  ALL_MEALS,
  MEAL_LABELS,
  canEditSpace,
  isTakeout,
  type Dish,
  type MealLog,
  type MealLogInput,
  type MealPlan,
  type MealType,
  type Space,
  type User,
} from '../types'
import { loadDinerPreference, toDinerMembers, type DinerMember } from '../utils/diners'
import { addDays, formatMonthDayWeek, getTodayString, getWeekDates, relativeDayLabel } from '../utils/date'
import { MEAL_META, defaultMealByHour } from '../utils/mealMeta'
import { MealHistoryView } from './MealHistoryView'
import { MealStatsView } from './MealStatsView'

export { getTodayString }

export type MealLogView = 'day' | 'all' | 'stats'

interface MealLogPageProps {
  currentSpace: Space | null
  currentUser: User
  view: MealLogView
  selectedDate: string
  onChangeDate: (date: string, options?: { replace?: boolean }) => void
  onChangeView: (view: MealLogView) => void
}

function greetingByHour(): string {
  const h = new Date().getHours()
  if (h < 10) return '早上好，今天早餐吃什么？'
  if (h < 14) return '中午好，记录一下午餐吧'
  if (h < 17) return '下午好，有吃下午茶吗？'
  if (h < 22) return '晚上好，今晚吃了什么好吃的？'
  return '夜深了，补记一下今天的饮食吧'
}

/** Segmented switch between the per-day journal, the dense all-records list and statistics. */
function LogViewSwitch({ view, onChange }: { view: MealLogView; onChange: (v: MealLogView) => void }) {
  const items: { v: MealLogView; label: string; icon: typeof List }[] = [
    { v: 'day', label: '按天记录', icon: CalendarDays },
    { v: 'all', label: '全部记录', icon: List },
    { v: 'stats', label: '饮食统计', icon: BarChart3 },
  ]
  return (
    <div role="tablist" className="relative inline-grid grid-cols-3 p-1 rounded-xl bg-stone-200/60">
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 w-[calc((100%-8px)/3)] rounded-[10px] bg-raised shadow-[var(--shadow-card)] transition-transform duration-300 ease-[cubic-bezier(0.22,0.8,0.24,1)]"
        style={{ transform: `translateX(${items.findIndex((i) => i.v === view) * 100}%)` }}
      />
      {items.map(({ v, label, icon: Icon }) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={view === v}
          onClick={() => onChange(v)}
          className={`relative z-10 h-8 px-2.5 sm:px-3.5 rounded-[10px] inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
            view === v ? 'text-stone-900' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <Icon className={`w-4 h-4 ${view === v ? 'text-brand-600' : ''}`} />
          {label}
        </button>
      ))}
    </div>
  )
}

export function MealLogPage({
  currentSpace,
  currentUser,
  view,
  selectedDate,
  onChangeDate,
  onChangeView,
}: MealLogPageProps) {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [uploadEnabled, setUploadEnabled] = useState(false)
  const [members, setMembers] = useState<DinerMember[]>([])

  useEffect(() => {
    let alive = true
    setMembers([])
    Promise.all([
      api.listDishes().catch(() => ({ dishes: [] as Dish[] })),
      api.listPlans().catch(() => ({ plans: [] as MealPlan[] })),
      api.uploadStatus().catch(() => ({ enabled: false })),
      currentSpace ? api.getSpace(currentSpace.id).catch(() => ({ members: [] })) : Promise.resolve({ members: [] }),
    ]).then(([dRes, pRes, upRes, spRes]) => {
      if (!alive) return
      setDishes(dRes.dishes || [])
      setPlans(pRes.plans || [])
      setUploadEnabled(Boolean(upRes.enabled))
      setMembers(toDinerMembers(spRes.members || []))
    })
    return () => {
      alive = false
    }
  }, [currentSpace?.id])

  const switcher = <LogViewSwitch view={view} onChange={onChangeView} />

  if (view === 'all') {
    return (
      <MealHistoryView
        key={currentSpace?.id}
        currentSpace={currentSpace}
        dishes={dishes}
        onDishesChange={setDishes}
        uploadEnabled={uploadEnabled}
        members={members}
        meId={currentUser.id}
        switcher={switcher}
        onOpenDay={(date) => onChangeDate(date)}
      />
    )
  }

  if (view === 'stats') {
    return (
      <MealStatsView
        key={currentSpace?.id}
        members={members}
        meId={currentUser.id}
        switcher={switcher}
        onOpenDay={(date) => onChangeDate(date)}
      />
    )
  }

  return (
    <MealDayView
      currentSpace={currentSpace}
      selectedDate={selectedDate}
      onChangeDate={onChangeDate}
      dishes={dishes}
      onDishesChange={setDishes}
      plans={plans}
      uploadEnabled={uploadEnabled}
      members={members}
      meId={currentUser.id}
      switcher={switcher}
    />
  )
}

function MealDayView({
  currentSpace,
  selectedDate,
  onChangeDate,
  dishes,
  onDishesChange,
  plans,
  uploadEnabled,
  members,
  meId,
  switcher,
}: {
  currentSpace: Space | null
  selectedDate: string
  onChangeDate: (date: string, options?: { replace?: boolean }) => void
  dishes: Dish[]
  onDishesChange: (dishes: Dish[]) => void
  plans: MealPlan[]
  uploadEnabled: boolean
  members: DinerMember[]
  meId: number
  switcher: React.ReactNode
}) {
  const spaceId = currentSpace?.id ?? 0
  // The day whose logs are on screen; lags behind selectedDate while an uncached day loads,
  // so the old content stays visible (dimmed) instead of flashing a spinner.
  const [shown, setShown] = useState<{ date: string; logs: MealLog[] } | null>(null)
  const [weekCounts, setWeekCounts] = useState<Record<string, number>>({})
  const [dayLoading, setDayLoading] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [dragX, setDragX] = useState(0)
  const dayCache = useRef(new Map<string, MealLog[]>())
  const countCache = useRef(new Map<string, Record<string, number>>())

  const [modalState, setModalState] = useState<{
    open: boolean
    editing: MealLog | null
    mealType: MealType
  }>({ open: false, editing: null, mealType: defaultMealByHour() })
  const [organizing, setOrganizing] = useState<MealLog | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState('')
  const [notice, setNotice] = useState('')

  const writable = canEditSpace(currentSpace)
  const today = getTodayString()
  const isToday = selectedDate === today
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate])
  const weekStart = weekDates[0]

  // Space switch: drop everything cached for the old space.
  useEffect(() => {
    dayCache.current.clear()
    countCache.current.clear()
    setShown(null)
  }, [spaceId])

  useEffect(() => {
    const dayKey = `${spaceId}:${selectedDate}`
    const weekKey = `${spaceId}:${weekStart}`
    const cachedDay = dayCache.current.get(dayKey)
    const cachedCounts = countCache.current.get(weekKey)
    if (cachedDay) setShown({ date: selectedDate, logs: cachedDay })
    if (cachedCounts) setWeekCounts(cachedCounts)
    setDayLoading(!cachedDay)

    let alive = true
    api
      .listMealLogs({ date: selectedDate, count_from: weekDates[0], count_to: weekDates[6] })
      .then((res) => {
        const logs = res.logs || []
        const counts = res.counts || {}
        dayCache.current.set(dayKey, logs)
        countCache.current.set(weekKey, counts)
        if (!alive) return
        setShown({ date: selectedDate, logs })
        setWeekCounts(counts)
        // Warm the neighbours so swiping to them is instant.
        for (const d of [addDays(selectedDate, -1), addDays(selectedDate, 1)]) {
          const k = `${spaceId}:${d}`
          if (!dayCache.current.has(k)) {
            api
              .listMealLogs({ date: d })
              .then((r) => dayCache.current.set(k, r.logs || []))
              .catch(() => {})
          }
        }
      })
      .catch(() => {
        if (alive) setShown((prev) => prev ?? { date: selectedDate, logs: [] })
      })
      .finally(() => {
        if (alive) setDayLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId, selectedDate, reloadTick])

  function invalidate(...dates: string[]) {
    for (const d of dates) {
      dayCache.current.delete(`${spaceId}:${d}`)
      countCache.current.delete(`${spaceId}:${getWeekDates(d)[0]}`)
    }
    setReloadTick((t) => t + 1)
  }

  const swipe = useHorizontalSwipe({
    onSwipeLeft: () => onChangeDate(addDays(selectedDate, 1), { replace: true }),
    onSwipeRight: () => onChangeDate(addDays(selectedDate, -1), { replace: true }),
    onDrag: setDragX,
    threshold: 72,
  })

  // ← / → switch days on desktop when nothing else has focus.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (modalState.open || organizing || lightboxUrl) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'ArrowLeft') onChangeDate(addDays(selectedDate, -1), { replace: true })
      if (e.key === 'ArrowRight') onChangeDate(addDays(selectedDate, 1), { replace: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedDate, onChangeDate, modalState.open, organizing, lightboxUrl])

  const shownDate = shown?.date ?? selectedDate
  const logs = shown?.logs ?? []
  const contentDir = useSlideDirection(shownDate)

  // Planned dishes for the shown weekday (1=Mon..7=Sun) from the latest confirmed plan.
  const plannedByMeal = useMemo(() => {
    const map: Record<MealType, { dishId: number; name: string }[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    }
    const targetPlan = plans.find((p) => p.status === 'confirmed') || plans[0]
    if (!targetPlan) return map
    const jsDay = new Date(shownDate + 'T00:00:00').getDay()
    const isoDay = jsDay === 0 ? 7 : jsDay
    for (const it of targetPlan.items || []) {
      if (it.day_of_week === isoDay && map[it.meal_type]) {
        map[it.meal_type].push({ dishId: it.dish_id, name: it.dish_name })
      }
    }
    return map
  }, [plans, shownDate])

  const logsByMeal = useMemo(() => {
    const map: Record<MealType, MealLog[]> = { breakfast: [], lunch: [], dinner: [], snack: [] }
    for (const l of logs) map[l.meal_type]?.push(l)
    return map
  }, [logs])

  const dishById = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes])

  const totalPhotos = logs.reduce((acc, l) => acc + (l.images?.length || 0), 0)
  const recordedMeals = ALL_MEALS.filter((m) => logsByMeal[m].length > 0)

  function flashNotice(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(''), 2600)
  }

  async function handleSaveLog(payload: MealLogInput) {
    const prevDate = modalState.editing?.log_date
    if (modalState.editing) {
      await api.updateMealLog(modalState.editing.id, payload)
      flashNotice('餐饮记录已更新')
    } else {
      await api.createMealLog(payload)
      flashNotice('已记下一餐！')
    }
    invalidate(payload.log_date, ...(prevDate ? [prevDate] : []))
    if (payload.log_date !== selectedDate) onChangeDate(payload.log_date)
  }

  async function handleQuickPlanCheckIn(meal: MealType) {
    const planned = plannedByMeal[meal]
    if (!writable || planned.length === 0) return
    const now = new Date()
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    await api.createMealLog({
      log_date: shownDate,
      meal_type: meal,
      title: planned.map((p) => p.name).join('、'),
      dish_ids: Array.from(new Set(planned.map((p) => p.dishId).filter((id) => id > 0))),
      notes: '按菜谱打卡',
      images: [],
      eaten_at: hhmm,
      eaten_at_source: 'auto',
      // Same "who ate" as the last log this person recorded here (just themselves by default).
      ...(members.length > 1 ? { diner_ids: loadDinerPreference(spaceId, members, meId) } : {}),
    })
    flashNotice(`已按菜谱记录${MEAL_LABELS[meal]}`)
    invalidate(shownDate)
  }

  async function handleDeleteLog(log: MealLog) {
    if (!window.confirm(`确定删除这条${MEAL_LABELS[log.meal_type]}记录「${log.title}」吗？`)) return
    await api.deleteMealLog(log.id)
    flashNotice('已删除记录')
    invalidate(log.log_date)
  }

  function openNew(meal: MealType) {
    setModalState({ open: true, editing: null, mealType: meal })
  }

  const rel = relativeDayLabel(selectedDate, today)
  const title = isToday ? greetingByHour() : `${rel ? rel + ' · ' : ''}${formatMonthDayWeek(selectedDate)}`

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex items-center justify-between gap-3">
        {switcher}
        {writable && (
          <button
            type="button"
            onClick={() => openNew(defaultMealByHour())}
            className="btn btn-primary hidden md:inline-flex"
          >
            <Plus className="w-4 h-4" />
            记录这一餐
          </button>
        )}
      </div>

      <div className="min-w-0">
        <h1
          key={isToday ? 'greet' : selectedDate}
          className="text-[21px] md:text-2xl font-bold text-stone-900 tracking-tight leading-snug animate-[fade-in_0.25s_ease-out]"
        >
          {title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-1.5 text-sm text-stone-500 tabular-nums">
          <span>{isToday ? `今天 · ${formatMonthDayWeek(selectedDate)}` : '补记或回顾这一天'}</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="flex gap-1" aria-hidden>
              {ALL_MEALS.map((m) => (
                <span
                  key={m}
                  className={`h-1.5 w-4 rounded-full transition-colors duration-300 ${
                    logsByMeal[m].length > 0 ? MEAL_META[m].dot : 'bg-stone-200'
                  }`}
                />
              ))}
            </span>
            已记录 {recordedMeals.length}/4 餐{totalPhotos > 0 ? ` · ${totalPhotos} 张照片` : ''}
          </span>
        </div>
      </div>

      <DateNavigator
        selectedDate={selectedDate}
        counts={weekCounts}
        spaceId={spaceId}
        onChange={(d) => onChangeDate(d, { replace: true })}
      />

      {!writable && currentSpace && (
        <Callout tone="readonly">你在「{currentSpace.name}」为旁观（只读）权限，可浏览但不可修改记录。</Callout>
      )}

      {notice && <Callout tone="success">{notice}</Callout>}

      {!shown ? (
        <LoadingBlock label="正在加载餐饮记录..." />
      ) : (
        <div className="overflow-x-clip touch-pan-y" {...swipe}>
          <div
            key={shownDate}
            className={`grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 ${slideClass(contentDir)} transition-opacity duration-200 ${
              dayLoading ? 'opacity-55' : ''
            }`}
            style={{
              transform: dragX ? `translateX(${dragX}px)` : undefined,
              transition: dragX ? 'none' : 'transform 0.25s ease-out, opacity 0.2s',
            }}
            aria-busy={dayLoading}
          >
            {ALL_MEALS.map((meal) => {
              const meta = MEAL_META[meal]
              const Icon = meta.icon
              const slotLogs = logsByMeal[meal]
              const planned = plannedByMeal[meal]

              return (
                <section key={meal} className="card overflow-hidden flex flex-col">
                  <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.badge}`}>
                        <Icon className="w-[18px] h-[18px]" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-semibold text-stone-900 text-[15px] leading-tight">{MEAL_LABELS[meal]}</h2>
                        <p className="text-xs text-stone-400 truncate mt-0.5">
                          {slotLogs.length > 0 ? `已记录 ${slotLogs.length} 条` : meta.hint}
                        </p>
                      </div>
                    </div>
                    {writable && (
                      <button
                        type="button"
                        onClick={() => openNew(meal)}
                        title={`记录${MEAL_LABELS[meal]}`}
                        aria-label={`记录${MEAL_LABELS[meal]}`}
                        className="btn-icon bg-stone-100/80 hover:bg-brand-50 hover:text-brand-700"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="px-4 pb-4 flex-1 flex flex-col gap-2.5">
                    {slotLogs.length === 0 ? (
                      <>
                        {writable ? (
                          <button
                            type="button"
                            onClick={() => openNew(meal)}
                            className="w-full h-14 px-4 rounded-xl border border-dashed border-stone-200 hover:border-brand-300 hover:bg-brand-50/40 flex items-center justify-center gap-2 text-sm text-stone-400 hover:text-brand-700 transition cursor-pointer"
                          >
                            {uploadEnabled ? <Camera className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                            {meta.emptyPrompt}
                          </button>
                        ) : (
                          <div className="h-14 rounded-xl bg-stone-50 flex items-center justify-center text-sm text-stone-400">
                            暂无{MEAL_LABELS[meal]}记录
                          </div>
                        )}

                        {writable && planned.length > 0 && (
                          <div className="pl-3 pr-1.5 py-1.5 rounded-xl bg-brand-50/70 flex items-center justify-between gap-2">
                            <div className="min-w-0 text-xs text-brand-900 truncate">
                              <span className="text-brand-600 font-semibold mr-1">计划</span>
                              {planned.map((p) => p.name).join('、')}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleQuickPlanCheckIn(meal)}
                              className="btn btn-sm btn-primary h-7 shadow-none shrink-0"
                            >
                              按菜谱打卡
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="divide-y divide-stone-100">
                        {slotLogs.map((entry) => (
                          <article key={entry.id} className="group py-3 first:pt-0 last:pb-0 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-stone-900 text-[15px] leading-snug break-words">
                                  {entry.title || `${MEAL_LABELS[meal]}（照片记录）`}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs text-stone-400">
                                  {entry.eaten_at && (
                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                      <Clock className="w-3 h-3" />
                                      {entry.eaten_at}
                                    </span>
                                  )}
                                  <DinerTag log={entry} members={members} />
                                  <LogAttribution log={entry} />
                                </div>
                              </div>

                              {writable && (
                                <div className="flex items-center shrink-0 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setModalState({ open: true, editing: entry, mealType: entry.meal_type })
                                    }
                                    title="编辑"
                                    aria-label="编辑"
                                    className="btn-icon w-8 h-8"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteLog(entry)}
                                    title="删除"
                                    aria-label="删除"
                                    className="btn-icon w-8 h-8 hover:text-red-600 hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {(writable || entry.dish_ids.length > 0) && (
                              <div className="flex flex-wrap gap-1.5">
                                {entry.dish_ids.map((id) => {
                                  const d = dishById.get(id)
                                  if (!d) return null
                                  return (
                                    <span key={id} className="chip bg-stone-100 text-stone-600">
                                      {d.name}
                                      {isTakeout(d) && <span className="text-violet-700">外卖</span>}
                                    </span>
                                  )
                                })}
                                {writable && (
                                  <button
                                    type="button"
                                    onClick={() => setOrganizing(entry)}
                                    className="chip bg-brand-50 text-brand-800 hover:bg-brand-100 transition cursor-pointer"
                                  >
                                    <BookmarkPlus className="w-3 h-3" />
                                    {entry.dish_ids.some((id) => dishById.has(id)) ? '调整菜品' : '存为菜品 / 关联'}
                                  </button>
                                )}
                              </div>
                            )}

                            {entry.notes && (
                              <p className="text-sm text-stone-600 leading-relaxed whitespace-pre-wrap break-words">
                                {entry.notes}
                              </p>
                            )}

                            {entry.images.length > 0 && (
                              <div
                                className={`grid gap-1.5 ${
                                  entry.images.length === 1
                                    ? 'grid-cols-1'
                                    : entry.images.length === 2
                                    ? 'grid-cols-2'
                                    : 'grid-cols-3'
                                }`}
                              >
                                {entry.images.map((url) => (
                                  <button
                                    key={url}
                                    type="button"
                                    onClick={() => setLightboxUrl(url)}
                                    className={`overflow-hidden rounded-xl bg-stone-100 cursor-zoom-in ${
                                      entry.images.length === 1 ? 'aspect-[4/3] max-h-56' : 'aspect-square'
                                    }`}
                                  >
                                    <img
                                      src={url}
                                      alt={entry.title}
                                      loading="lazy"
                                      className="w-full h-full object-cover hover:scale-[1.03] transition duration-300"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )
            })}
          </div>
          <p className="md:hidden text-center text-[11px] text-stone-400 mt-4">左右滑动切换日期</p>
        </div>
      )}

      {writable && (
        <Fab
          icon={<Plus className="w-5 h-5" />}
          label={isToday ? `记录${MEAL_LABELS[defaultMealByHour()]}` : '补记一餐'}
          onClick={() => openNew(defaultMealByHour())}
        />
      )}

      {modalState.open && writable && (
        <MealLogModal
          initial={modalState.editing}
          defaultDate={selectedDate}
          defaultMealType={modalState.mealType}
          dishes={dishes}
          plannedDishesForSlot={plannedByMeal[modalState.mealType]}
          uploadEnabled={uploadEnabled}
          members={members}
          meId={meId}
          spaceId={spaceId}
          onClose={() => setModalState((prev) => ({ ...prev, open: false, editing: null }))}
          onSave={handleSaveLog}
        />
      )}

      {organizing && writable && (
        <MealLogDishesModal
          log={organizing}
          onClose={() => setOrganizing(null)}
          onSaved={(log, library, created) => {
            onDishesChange(library)
            flashNotice(created > 0 ? `已存入 ${created} 个菜品并关联` : '已更新关联的菜品')
            invalidate(log.log_date)
          }}
        />
      )}

      {lightboxUrl && <PhotoLightbox url={lightboxUrl} onClose={() => setLightboxUrl('')} />}
    </div>
  )
}
