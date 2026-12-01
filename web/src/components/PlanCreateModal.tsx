import { useMemo, useState } from 'react'
import { Minus, Plus, Sparkles, X } from 'lucide-react'
import { ALL_MEALS, DAY_LABELS, MEAL_LABELS, type MealType, type SlotConfig } from '../types'

interface PlanCreateModalProps {
  onClose: () => void
  onCreate: (payload: { title: string; start_date?: string; slots: SlotConfig[] }) => Promise<void>
}

type MatrixState = Record<string, number>

function slotKey(day: number, meal: MealType) {
  return `${day}:${meal}`
}

function defaultTitle(): string {
  const now = new Date()
  const month = now.getMonth() + 1
  const day = now.getDate()
  return `${month}月${day}日 周菜谱规划`
}

export function PlanCreateModal({ onClose, onCreate }: PlanCreateModalProps) {
  const [title, setTitle] = useState(defaultTitle)
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [defaultDishes, setDefaultDishes] = useState(2)
  const [matrix, setMatrix] = useState<MatrixState>(() => {
    const init: MatrixState = {}
    for (let d = 1; d <= 5; d++) init[slotKey(d, 'dinner')] = 2
    init[slotKey(6, 'lunch')] = 2
    init[slotKey(7, 'lunch')] = 2
    return init
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const selectedDays = useMemo(() => {
    const s = new Set<number>()
    for (const [k, v] of Object.entries(matrix)) {
      if (v > 0) s.add(Number(k.split(':')[0]))
    }
    return s
  }, [matrix])

  const slots: SlotConfig[] = useMemo(() => {
    const out: SlotConfig[] = []
    for (let day = 1; day <= 7; day++) {
      for (const meal of ALL_MEALS) {
        const cnt = matrix[slotKey(day, meal)] || 0
        if (cnt > 0) {
          out.push({ day_of_week: day, meal_type: meal, dish_count: cnt })
        }
      }
    }
    return out
  }, [matrix])

  function toggleDay(day: number) {
    setMatrix((prev) => {
      const next = { ...prev }
      const hasAny = ALL_MEALS.some((m) => (next[slotKey(day, m)] || 0) > 0)
      if (hasAny) {
        for (const m of ALL_MEALS) delete next[slotKey(day, m)]
      } else {
        const defaultMeal: MealType = day <= 5 ? 'dinner' : 'lunch'
        next[slotKey(day, defaultMeal)] = defaultDishes
      }
      return next
    })
  }

  function toggleSlot(day: number, meal: MealType) {
    const key = slotKey(day, meal)
    setMatrix((prev) => {
      const next = { ...prev }
      if ((next[key] || 0) > 0) {
        delete next[key]
      } else {
        next[key] = defaultDishes
      }
      return next
    })
  }

  function changeCount(day: number, meal: MealType, delta: number) {
    const key = slotKey(day, meal)
    setMatrix((prev) => {
      const cur = prev[key] || 0
      const nextVal = Math.max(0, Math.min(6, cur + delta))
      const next = { ...prev }
      if (nextVal === 0) delete next[key]
      else next[key] = nextVal
      return next
    })
  }

  function applyPreset(
    preset: 'weekday-dinner-weekend-lunch' | 'all-lunch-dinner' | 'weekday-dinner' | 'all-three'
  ) {
    const next: MatrixState = {}
    if (preset === 'weekday-dinner-weekend-lunch') {
      for (let d = 1; d <= 5; d++) next[slotKey(d, 'dinner')] = defaultDishes
      next[slotKey(6, 'lunch')] = defaultDishes
      next[slotKey(7, 'lunch')] = defaultDishes
    } else if (preset === 'all-lunch-dinner') {
      for (let d = 1; d <= 7; d++) {
        next[slotKey(d, 'lunch')] = defaultDishes
        next[slotKey(d, 'dinner')] = defaultDishes
      }
    } else if (preset === 'weekday-dinner') {
      for (let d = 1; d <= 5; d++) next[slotKey(d, 'dinner')] = defaultDishes
    } else if (preset === 'all-three') {
      for (let d = 1; d <= 7; d++) {
        next[slotKey(d, 'breakfast')] = 1
        next[slotKey(d, 'lunch')] = defaultDishes
        next[slotKey(d, 'dinner')] = defaultDishes
      }
    }
    setMatrix(next)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (slots.length === 0) {
      setError('请至少勾选一天的某一顿饭')
      return
    }
    setSubmitting(true)
    try {
      await onCreate({
        title: title.trim() || defaultTitle(),
        start_date: startDate || undefined,
        slots,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成菜谱失败')
    } finally {
      setSubmitting(false)
    }
  }

  const totalDishes = slots.reduce((sum, s) => sum + s.dish_count, 0)

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-3xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Fixed Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-4 pb-3.5 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-stone-900">新建菜谱规划</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                勾选规划天数与每一顿饭，自动从菜品库填充并汇总采买食材
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">规划名称</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：本周采购菜单"
                className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">参考日期（可选）</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
          </div>

          {/* Step 1: Days multi-select + quick presets */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-medium text-stone-700">1. 选择规划天数（周一至周日）</label>
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span>默认每顿</span>
                <select
                  value={defaultDishes}
                  onChange={(e) => setDefaultDishes(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-stone-800"
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 道菜
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                const active = selectedDays.has(d)
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDay(d)}
                    className={`h-11 sm:h-10 rounded-xl text-xs sm:text-sm font-medium transition active:scale-95 cursor-pointer ${
                      active
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {DAY_LABELS[d]}
                  </button>
                )
              })}
            </div>

            <div className="flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto no-scrollbar pt-0.5 pb-1">
              <span className="text-xs text-stone-500 shrink-0">快捷：</span>
              <button
                type="button"
                onClick={() => applyPreset('weekday-dinner-weekend-lunch')}
                className="text-xs px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/70 shrink-0 cursor-pointer"
              >
                周一~五晚餐 + 周末午餐
              </button>
              <button
                type="button"
                onClick={() => applyPreset('weekday-dinner')}
                className="text-xs px-3 py-1.5 rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200 shrink-0 cursor-pointer"
              >
                仅工作日晚餐
              </button>
              <button
                type="button"
                onClick={() => applyPreset('all-lunch-dinner')}
                className="text-xs px-3 py-1.5 rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200 shrink-0 cursor-pointer"
              >
                全周午+晚餐
              </button>
              <button
                type="button"
                onClick={() => applyPreset('all-three')}
                className="text-xs px-3 py-1.5 rounded-full bg-stone-100 text-stone-700 hover:bg-stone-200 shrink-0 cursor-pointer"
              >
                全周三餐
              </button>
            </div>
          </div>

          {/* Step 2: Per-day meal matrix */}
          <div className="space-y-2">
            <label className="block text-sm font-medium text-stone-700">
              2. 勾选每一天的餐次与菜品数量
            </label>
            <div className="border border-stone-200 rounded-xl overflow-hidden divide-y divide-stone-100">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <div
                  key={day}
                  className="px-3.5 py-3 sm:py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 bg-white"
                >
                  <div className="w-12 font-semibold text-sm text-stone-800 shrink-0">
                    {DAY_LABELS[day]}
                  </div>
                  <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ALL_MEALS.map((meal) => {
                      const count = matrix[slotKey(day, meal)] || 0
                      const checked = count > 0
                      return (
                        <div
                          key={meal}
                          className={`min-h-[42px] sm:min-h-[36px] rounded-xl sm:rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-1.5 transition ${
                            checked
                              ? 'border-amber-400 bg-amber-50/70 text-amber-900'
                              : 'border-stone-200 bg-stone-50/40 text-stone-500'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSlot(day, meal)}
                            className="text-xs font-medium flex-1 text-left py-1 cursor-pointer"
                          >
                            {MEAL_LABELS[meal]}
                          </button>
                          {checked ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => changeCount(day, meal, -1)}
                                className="w-7 h-7 sm:w-5 sm:h-5 rounded-lg sm:rounded bg-white border border-amber-300 flex items-center justify-center active:bg-amber-100 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                              </button>
                              <span className="text-xs font-semibold w-4 text-center">{count}</span>
                              <button
                                type="button"
                                onClick={() => changeCount(day, meal, 1)}
                                className="w-7 h-7 sm:w-5 sm:h-5 rounded-lg sm:rounded bg-white border border-amber-300 flex items-center justify-center active:bg-amber-100 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggleSlot(day, meal)}
                              className="text-xs text-stone-400 hover:text-amber-700 px-1 py-1 cursor-pointer"
                            >
                              +选
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        {/* Fixed Bottom Footer */}
        <div className="px-5 sm:px-6 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-4 border-t border-stone-100 bg-white shrink-0 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between">
          <div className="text-xs text-stone-500 text-center sm:text-left">
            已选 <span className="font-semibold text-stone-800">{selectedDays.size}</span> 天 ·{' '}
            <span className="font-semibold text-stone-800">{slots.length}</span> 顿饭 · 共{' '}
            <span className="font-semibold text-amber-700">{totalDishes}</span> 道菜
          </div>
          <div className="grid grid-cols-3 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || slots.length === 0}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 shadow-xs cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {submitting ? '正在生成...' : '自动生成菜谱'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
