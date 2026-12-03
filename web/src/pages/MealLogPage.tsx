import { useEffect, useMemo, useState } from 'react'
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Edit3,
  Eye,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Utensils,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { MealLogModal } from '../components/MealLogModal'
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
    accentBorder: string
    emptyPrompt: string
  }
> = {
  breakfast: {
    icon: Coffee,
    hint: '晨间开启元气',
    badgeBg: 'bg-amber-100 text-amber-800',
    accentBorder: 'border-amber-200/80',
    emptyPrompt: '记录今天早餐吃了什么',
  },
  lunch: {
    icon: Sun,
    hint: '午间能量补给',
    badgeBg: 'bg-orange-100 text-orange-800',
    accentBorder: 'border-orange-200/80',
    emptyPrompt: '记录今天午餐吃了什么',
  },
  dinner: {
    icon: Moon,
    hint: '温暖晚间时光',
    badgeBg: 'bg-indigo-100 text-indigo-800',
    accentBorder: 'border-indigo-200/80',
    emptyPrompt: '记录今天晚餐吃了什么',
  },
  snack: {
    icon: Sparkles,
    hint: '下午茶 · 零食 · 夜宵',
    badgeBg: 'bg-emerald-100 text-emerald-800',
    accentBorder: 'border-emerald-200/80',
    emptyPrompt: '记录零食、水果或下午茶',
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

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Hero Header Card: Immediately clear that this is the Daily Dining Journal */}
      <div className="bg-gradient-to-br from-amber-50/90 via-white to-orange-50/50 rounded-2xl border border-amber-200/70 p-4 md:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-600 text-white">
                <Utensils className="w-3 h-3" />
                {isToday ? '今日餐饮' : dateDisplay}
              </span>
              {currentSpace && (
                <span className="text-xs text-stone-500 font-medium">{currentSpace.name}</span>
              )}
              <span className="text-xs text-stone-500 tabular-nums">
                · 已记 {recordedMealCount}/4 餐
                {totalPhotosToday > 0 ? ` · ${totalPhotosToday} 张照片` : ''}
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-stone-900 tracking-tight mt-1.5">
              {isToday ? greetingByHour() : `${dateDisplay} 的饮食记录`}
            </h1>
            <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
              点下方任意餐次即可快速记下吃过的菜，{uploadEnabled ? '支持随手拍图附带保存' : '轻松回顾每天三餐'}
            </p>
          </div>

          {writable && (
            <button
              type="button"
              onClick={() =>
                setModalState({
                  open: true,
                  editing: null,
                  mealType: defaultMealByHour(),
                })
              }
              className="hidden md:inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              记录这一餐
            </button>
          )}
        </div>

        {/* Compact 7-Day Week Navigator Strip */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => onChangeDate(addDays(selectedDate, -7))}
            title="上一周"
            className="w-8 h-12 rounded-xl bg-white/90 hover:bg-white border border-stone-200/80 text-stone-500 hover:text-stone-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex-1 grid grid-cols-7 gap-1 sm:gap-1.5">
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
                  className={`h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer border ${
                    active
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : isDayToday
                      ? 'bg-amber-50 text-amber-900 border-amber-300/90 hover:bg-amber-100/70'
                      : 'bg-white/90 text-stone-700 border-stone-200/70 hover:bg-white hover:border-stone-300'
                  }`}
                >
                  <span
                    className={`text-[10px] leading-none ${
                      active ? 'text-amber-100' : 'text-stone-400'
                    }`}
                  >
                    周{WEEKDAY_SHORT[dt.getDay()]}
                  </span>
                  <span className="text-xs sm:text-sm font-bold leading-none tabular-nums">
                    {dt.getDate()}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      count > 0
                        ? active
                          ? 'bg-white'
                          : 'bg-emerald-500'
                        : 'bg-transparent'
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
            className="w-8 h-12 rounded-xl bg-white/90 hover:bg-white border border-stone-200/80 text-stone-500 hover:text-stone-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Date Jump & Back to Today */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="选择日期"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) onChangeDate(e.target.value)
              }}
              className="px-2.5 py-1 rounded-lg border border-stone-200 bg-white text-stone-700 text-xs focus:outline-none focus:border-amber-500"
            />
            {!isToday && (
              <button
                type="button"
                onClick={() => onChangeDate(today)}
                className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-medium cursor-pointer"
              >
                回到今天
              </button>
            )}
          </div>
          <span className="text-stone-400 hidden sm:inline">绿点表示当天已有饮食记录</span>
        </div>
      </div>

      {!writable && currentSpace && (
        <div className="px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs sm:text-sm text-sky-800 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-sky-600" />
          <span>你在「{currentSpace.name}」为旁观（只读）权限，可浏览餐饮记录，不可新增或修改。</span>
        </div>
      )}

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* 4-Meal Slot Cards: 2x2 on Desktop, Clean Vertical Timeline on Mobile */}
      {loading ? (
        <div className="text-center py-14 text-stone-400 text-sm">正在加载餐饮记录...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
          {ALL_MEALS.map((meal) => {
            const meta = MEAL_META[meal]
            const Icon = meta.icon
            const slotLogs = logsByMeal[meal]
            const planned = plannedByMeal[meal]

            return (
              <section
                key={meal}
                className="bg-white rounded-2xl border border-stone-200/85 overflow-hidden flex flex-col"
              >
                {/* Slot Header */}
                <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between gap-2 bg-stone-50/50">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${meta.badgeBg}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-bold text-stone-900 text-sm sm:text-base">
                          {MEAL_LABELS[meal]}
                        </h2>
                        {slotLogs.length > 0 && (
                          <span className="text-[11px] font-semibold px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 tabular-nums">
                            {slotLogs.length} 条
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-stone-400 truncate">{meta.hint}</p>
                    </div>
                  </div>

                  {writable && (
                    <button
                      type="button"
                      onClick={() =>
                        setModalState({
                          open: true,
                          editing: null,
                          mealType: meal,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 transition cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {slotLogs.length > 0 ? '再记一笔' : '记一餐'}
                    </button>
                  )}
                </div>

                {/* Slot Body */}
                <div className="p-3.5 sm:p-4 flex-1 flex flex-col gap-3">
                  {slotLogs.length === 0 ? (
                    <div className="flex-1 flex flex-col justify-between gap-2.5">
                      {writable ? (
                        <button
                          type="button"
                          onClick={() =>
                            setModalState({
                              open: true,
                              editing: null,
                              mealType: meal,
                            })
                          }
                          className="w-full py-6 px-4 rounded-xl border border-dashed border-stone-300/90 hover:border-amber-400 bg-stone-50/50 hover:bg-amber-50/40 flex flex-col items-center justify-center gap-1.5 text-stone-500 hover:text-amber-800 transition cursor-pointer group"
                        >
                          <div className="w-9 h-9 rounded-full bg-white border border-stone-200 group-hover:border-amber-300 flex items-center justify-center shadow-2xs">
                            <Plus className="w-4 h-4 text-amber-600" />
                          </div>
                          <span className="text-xs sm:text-sm font-medium">{meta.emptyPrompt}</span>
                          {uploadEnabled && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-stone-400">
                              <Camera className="w-3 h-3" /> 支持拍图上传
                            </span>
                          )}
                        </button>
                      ) : (
                        <div className="py-6 text-center text-xs text-stone-400">
                          暂无{MEAL_LABELS[meal]}记录
                        </div>
                      )}

                      {writable && planned.length > 0 && (
                        <div className="px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200/70 flex items-center justify-between gap-2">
                          <div className="min-w-0 text-xs text-amber-900 truncate">
                            <span className="text-amber-700 font-medium">菜谱计划：</span>
                            {planned.map((p) => p.name).join('、')}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleQuickPlanCheckIn(meal)}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                          >
                            按菜谱打卡
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    slotLogs.map((entry) => (
                      <article
                        key={entry.id}
                        className="rounded-xl border border-stone-200/80 bg-stone-50/40 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="font-semibold text-stone-900 text-sm sm:text-[15px] leading-snug">
                              {entry.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
                              {entry.eaten_at && (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Clock className="w-3 h-3" />
                                  {entry.eaten_at}
                                </span>
                              )}
                              {entry.author_name && (
                                <span className="px-1.5 py-0.2 rounded bg-stone-200/70 text-stone-600">
                                  {entry.author_name}
                                </span>
                              )}
                            </div>
                          </div>

                          {writable && (
                            <div className="flex items-center gap-0.5 shrink-0">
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
                                className="p-1.5 rounded-lg text-stone-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteLog(entry)}
                                title="删除"
                                className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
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
                                <span
                                  key={id}
                                  className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/60"
                                >
                                  {d.name}
                                </span>
                              )
                            })}
                          </div>
                        )}

                        {entry.notes && (
                          <p className="text-xs text-stone-600 leading-relaxed whitespace-pre-wrap">
                            {entry.notes}
                          </p>
                        )}

                        {entry.images.length > 0 && (
                          <div
                            className={`grid gap-1.5 pt-0.5 ${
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
                                className={`overflow-hidden rounded-xl border border-stone-200/80 bg-stone-100 cursor-zoom-in ${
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
                    ))
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Mobile Sticky Bottom Quick-Record Bar */}
      {writable && (
        <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-4 py-2 bg-gradient-to-t from-[#faf8f5] via-[#faf8f5]/95 to-transparent pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() =>
                setModalState({
                  open: true,
                  editing: null,
                  mealType: defaultMealByHour(),
                })
              }
              className="w-full h-11 rounded-2xl bg-amber-600 hover:bg-amber-700 active:scale-[0.98] text-white font-semibold text-sm shadow-lg shadow-amber-600/25 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {isToday ? `记录今日${MEAL_LABELS[defaultMealByHour()]}` : `补记 ${dateDisplay} 餐饮`}
            </button>
          </div>
        </div>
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
