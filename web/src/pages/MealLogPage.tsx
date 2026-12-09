import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Edit3,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { MealLogModal } from '../components/MealLogModal'
import { Callout, Fab, LoadingBlock, PageHeader } from '../components/ui'
import {
  ALL_MEALS,
  MEAL_LABELS,
  canEditSpace,
  type Dish,
  type MealLog,
  type MealPlan,
  type MealType,
  type Space,
} from '../types'

interface MealLogPageProps {
  currentSpace: Space | null
  selectedDate: string
  onChangeDate: (date: string) => void
}

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六']

const MEAL_META: Record<
  MealType,
  {
    icon: typeof Coffee
    hint: string
    badgeBg: string
    emptyPrompt: string
  }
> = {
  breakfast: {
    icon: Coffee,
    hint: '晨间开启元气',
    badgeBg: 'bg-amber-100 text-amber-700',
    emptyPrompt: '记下早餐吃了什么',
  },
  lunch: {
    icon: Sun,
    hint: '午间能量补给',
    badgeBg: 'bg-orange-100 text-orange-700',
    emptyPrompt: '记下午餐吃了什么',
  },
  dinner: {
    icon: Moon,
    hint: '温暖晚间时光',
    badgeBg: 'bg-indigo-100 text-indigo-700',
    emptyPrompt: '记下晚餐吃了什么',
  },
  snack: {
    icon: Sparkles,
    hint: '下午茶 · 零食 · 夜宵',
    badgeBg: 'bg-emerald-100 text-emerald-700',
    emptyPrompt: '记下零食、水果或下午茶',
  },
}

export function getTodayString(): string {
  const d = new Date()
  return formatDateYMD(d)
}

function formatDateYMD(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseYMD(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function addDays(ymd: string, delta: number): string {
  const d = parseYMD(ymd)
  d.setDate(d.getDate() + delta)
  return formatDateYMD(d)
}

function getWeekDates(centerYMD: string): string[] {
  const d = parseYMD(centerYMD)
  const dayOfWeek = d.getDay() // 0=Sun..6=Sat
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
  const mon = new Date(d)
  mon.setDate(d.getDate() + diffToMon)
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(mon)
    cur.setDate(mon.getDate() + i)
    return formatDateYMD(cur)
  })
}

function defaultMealByHour(): MealType {
  const h = new Date().getHours()
  if (h < 10) return 'breakfast'
  if (h < 15) return 'lunch'
  if (h < 21) return 'dinner'
  return 'snack'
}

function greetingByHour(): string {
  const h = new Date().getHours()
  if (h < 10) return '早上好，今天早餐吃什么？'
  if (h < 14) return '中午好，记录一下午餐吧'
  if (h < 17) return '下午好，有吃下午茶吗？'
  if (h < 22) return '晚上好，今晚吃了什么好吃的？'
  return '夜深了，补记一下今天的饮食吧'
}

export function MealLogPage({ currentSpace, selectedDate, onChangeDate }: MealLogPageProps) {
  const [logs, setLogs] = useState<MealLog[]>([])
  const [weekCounts, setWeekCounts] = useState<Record<string, number>>({})
  const [dishes, setDishes] = useState<Dish[]>([])
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [uploadEnabled, setUploadEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [modalState, setModalState] = useState<{
    open: boolean
    editing: MealLog | null
    mealType: MealType
  }>({ open: false, editing: null, mealType: defaultMealByHour() })
  const [lightboxUrl, setLightboxUrl] = useState('')
  const [notice, setNotice] = useState('')

  const writable = canEditSpace(currentSpace)
  const today = getTodayString()
  const isToday = selectedDate === today
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate])

  async function loadAll() {
    setLoading(true)
    try {
      const [lRes, dRes, pRes, upRes] = await Promise.all([
        api.listMealLogs({
          date: selectedDate,
          count_from: weekDates[0],
          count_to: weekDates[6],
        }),
        api.listDishes(),
        api.listPlans(),
        api.uploadStatus().catch(() => ({ enabled: false })),
      ])
      setLogs(lRes.logs || [])
      setWeekCounts(lRes.counts || {})
      setDishes(dRes.dishes || [])
      setPlans(pRes.plans || [])
      setUploadEnabled(Boolean(upRes.enabled))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [currentSpace?.id, selectedDate])

  // Find planned dishes for the selected date's weekday (1=Mon..7=Sun) from the latest confirmed plan
  const plannedByMeal = useMemo(() => {
    const map: Record<MealType, { dishId: number; name: string }[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    }
    const targetPlan = plans.find((p) => p.status === 'confirmed') || plans[0]
    if (!targetPlan) return map
    const jsDay = parseYMD(selectedDate).getDay()
    const isoDay = jsDay === 0 ? 7 : jsDay
    for (const it of targetPlan.items || []) {
      if (it.day_of_week === isoDay && map[it.meal_type]) {
        map[it.meal_type].push({ dishId: it.dish_id, name: it.dish_name })
      }
    }
    return map
  }, [plans, selectedDate])

  const logsByMeal = useMemo(() => {
    const map: Record<MealType, MealLog[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    }
    for (const l of logs) {
      if (map[l.meal_type]) {
        map[l.meal_type].push(l)
      }
    }
    return map
  }, [logs])

  const dishById = useMemo(() => {
    const m = new Map<number, Dish>()
    for (const d of dishes) m.set(d.id, d)
    return m
  }, [dishes])

  const totalPhotosToday = useMemo(
    () => logs.reduce((acc, l) => acc + (l.images?.length || 0), 0),
    [logs]
  )
  const recordedMealCount = useMemo(
    () => ALL_MEALS.filter((m) => logsByMeal[m].length > 0).length,
    [logsByMeal]
  )

  function flashNotice(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(''), 2600)
  }

  async function handleSaveLog(
    payload: Omit<MealLog, 'id' | 'space_id' | 'user_id' | 'author_name' | 'created_at' | 'updated_at'>
  ) {
    if (modalState.editing) {
      await api.updateMealLog(modalState.editing.id, payload)
      flashNotice('餐饮记录已更新')
    } else {
      await api.createMealLog(payload)
      flashNotice('已记下一餐！')
    }
    if (payload.log_date !== selectedDate) {
      onChangeDate(payload.log_date)
    } else {
      await loadAll()
    }
  }

  async function handleQuickPlanCheckIn(meal: MealType) {
    const planned = plannedByMeal[meal]
    if (!writable || planned.length === 0) return
    const now = new Date()
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    await api.createMealLog({
      log_date: selectedDate,
      meal_type: meal,
      title: planned.map((p) => p.name).join('、'),
      dish_ids: Array.from(new Set(planned.map((p) => p.dishId).filter((id) => id > 0))),
      notes: '按菜谱打卡',
      images: [],
      eaten_at: hhmm,
    })
    flashNotice(`已按菜谱记录${MEAL_LABELS[meal]}`)
    await loadAll()
  }

  async function handleDeleteLog(log: MealLog) {
    if (!window.confirm(`确定删除这条${MEAL_LABELS[log.meal_type]}记录「${log.title}」吗？`)) return
    await api.deleteMealLog(log.id)
    flashNotice('已删除记录')
    await loadAll()
  }

  const parsedDate = parseYMD(selectedDate)
  const dateDisplay = `${parsedDate.getMonth() + 1}月${parsedDate.getDate()}日 周${WEEKDAY_SHORT[parsedDate.getDay()]}`

  const weekStart = parseYMD(weekDates[0])
  const weekEnd = parseYMD(weekDates[6])
  const weekRangeLabel = `${weekStart.getMonth() + 1}月${weekStart.getDate()}日 – ${
    weekEnd.getMonth() !== weekStart.getMonth() ? `${weekEnd.getMonth() + 1}月` : ''
  }${weekEnd.getDate()}日`

  function openNew(meal: MealType) {
    setModalState({ open: true, editing: null, mealType: meal })
  }

  return (
    <div className="space-y-5 md:space-y-6">
      <PageHeader
        title={isToday ? greetingByHour() : `${dateDisplay} 的饮食`}
        subtitle={
          <span className="tabular-nums">
            {isToday ? `今天 · ${dateDisplay}` : '补记或回顾这一天'} · 已记录 {recordedMealCount}/4 餐
            {totalPhotosToday > 0 ? ` · ${totalPhotosToday} 张照片` : ''}
          </span>
        }
        actions={
          writable && (
            <button type="button" onClick={() => openNew(defaultMealByHour())} className="btn btn-primary">
              <Plus className="w-4 h-4" />
              记录这一餐
            </button>
          )
        }
      />

      {/* Week navigator */}
      <div className="card p-2 sm:p-2.5">
        <div className="flex items-center justify-between px-1.5 pb-2 pt-0.5">
          <span className="text-xs font-medium text-stone-500 tabular-nums">{weekRangeLabel}</span>
          <div className="flex items-center gap-1.5">
            {!isToday && (
              <button
                type="button"
                onClick={() => onChangeDate(today)}
                className="btn btn-sm btn-soft h-7"
              >
                回到今天
              </button>
            )}
            <label className="relative btn-icon w-7 h-7" title="选择日期">
              <CalendarDays className="w-4 h-4" />
              <input
                type="date"
                aria-label="选择日期"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) onChangeDate(e.target.value)
                }}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker?.()
                  } catch {
                    /* older browsers fall back to native focus */
                  }
                }}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
            </label>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeDate(addDays(selectedDate, -7))}
            title="上一周"
            className="btn-icon w-8 h-14 shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 grid grid-cols-7 gap-1">
            {weekDates.map((dStr) => {
              const dt = parseYMD(dStr)
              const active = dStr === selectedDate
              const isDayToday = dStr === today
              const count = weekCounts[dStr] || 0
              return (
                <button
                  key={dStr}
                  type="button"
                  onClick={() => onChangeDate(dStr)}
                  className={`h-14 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    active
                      ? 'bg-brand-600 text-white shadow-[var(--shadow-brand)]'
                      : 'hover:bg-stone-100 text-stone-700'
                  }`}
                >
                  <span
                    className={`text-[11px] leading-none ${
                      active ? 'text-white/80' : isDayToday ? 'text-brand-600 font-semibold' : 'text-stone-400'
                    }`}
                  >
                    {isDayToday ? '今天' : `周${WEEKDAY_SHORT[dt.getDay()]}`}
                  </span>
                  <span
                    className={`text-base font-bold leading-none tabular-nums ${
                      !active && isDayToday ? 'text-brand-600' : ''
                    }`}
                  >
                    {dt.getDate()}
                  </span>
                  <span
                    className={`w-1 h-1 rounded-full ${
                      count > 0 ? (active ? 'bg-white' : 'bg-emerald-500') : 'bg-transparent'
                    }`}
                  />
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={() => onChangeDate(addDays(selectedDate, 7))}
            title="下一周"
            className="btn-icon w-8 h-14 shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!writable && currentSpace && (
        <Callout tone="readonly">你在「{currentSpace.name}」为旁观（只读）权限，可浏览但不可修改记录。</Callout>
      )}

      {notice && <Callout tone="success">{notice}</Callout>}

      {loading ? (
        <LoadingBlock label="正在加载餐饮记录..." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          {ALL_MEALS.map((meal) => {
            const meta = MEAL_META[meal]
            const Icon = meta.icon
            const slotLogs = logsByMeal[meal]
            const planned = plannedByMeal[meal]

            return (
              <section key={meal} className="card overflow-hidden flex flex-col">
                <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.badgeBg}`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-semibold text-stone-900 text-[15px] leading-tight">
                        {MEAL_LABELS[meal]}
                      </h2>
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
                              <div className="font-semibold text-stone-900 text-[15px] leading-snug">
                                {entry.title}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-stone-400">
                                {entry.eaten_at && (
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Clock className="w-3 h-3" />
                                    {entry.eaten_at}
                                  </span>
                                )}
                                {entry.author_name && <span>by {entry.author_name}</span>}
                              </div>
                            </div>

                            {writable && (
                              <div className="flex items-center shrink-0 md:opacity-0 md:group-hover:opacity-100 transition">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setModalState({
                                      open: true,
                                      editing: entry,
                                      mealType: entry.meal_type,
                                    })
                                  }
                                  title="编辑"
                                  className="btn-icon w-8 h-8"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteLog(entry)}
                                  title="删除"
                                  className="btn-icon w-8 h-8 hover:text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {entry.dish_ids.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {entry.dish_ids.map((id) => {
                                const d = dishById.get(id)
                                if (!d) return null
                                return (
                                  <span key={id} className="chip bg-stone-100 text-stone-600">
                                    {d.name}
                                  </span>
                                )
                              })}
                            </div>
                          )}

                          {entry.notes && (
                            <p className="text-sm text-stone-600 leading-relaxed whitespace-pre-wrap">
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
                                    entry.images.length === 1 ? 'h-48' : 'aspect-square'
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
      )}

      {writable && (
        <Fab
          icon={<Plus className="w-5 h-5" />}
          label={isToday ? `记录${MEAL_LABELS[defaultMealByHour()]}` : '补记一餐'}
          onClick={() => openNew(defaultMealByHour())}
        />
      )}

      {/* Create / Edit Modal */}
      {modalState.open && writable && (
        <MealLogModal
          initial={modalState.editing}
          defaultDate={selectedDate}
          defaultMealType={modalState.mealType}
          dishes={dishes}
          plannedDishesForSlot={plannedByMeal[modalState.mealType]}
          uploadEnabled={uploadEnabled}
          onClose={() => setModalState((prev) => ({ ...prev, open: false, editing: null }))}
          onSave={handleSaveLog}
        />
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl('')}
          className="fixed inset-0 z-[70] bg-stone-950/85 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl('')}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="餐食照片大图"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88dvh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  )
}
