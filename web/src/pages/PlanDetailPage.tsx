import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  Mail,
  Plus,
  RefreshCw,
  Share2,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { SharePlanModal, type ShareMode } from '../components/SharePlanModal'
import {
  ALL_MEALS,
  DAY_LABELS,
  MEAL_LABELS,
  formatQty,
  type Dish,
  type GroceryItem,
  type MealPlan,
  type MealType,
  type PlanItem,
} from '../types'

interface PlanDetailPageProps {
  planId: number
  canEdit: boolean
  spaceName?: string
  onBack: () => void
  onDeleted: () => void
}

type GroceryFilter = 'all' | 'ingredient' | 'seasoning' | 'todo'

const CATEGORY_DOT: Record<string, string> = {
  荤菜: 'bg-rose-500',
  素菜: 'bg-emerald-500',
  半荤半素: 'bg-amber-500',
  汤羹: 'bg-sky-500',
  主食: 'bg-orange-400',
  凉菜: 'bg-teal-500',
  早餐: 'bg-yellow-500',
  其他: 'bg-stone-400',
}

const MEAL_BADGE: Record<MealType, string> = {
  breakfast: 'bg-yellow-50 text-yellow-800 border-yellow-200/70',
  lunch: 'bg-amber-50 text-amber-800 border-amber-200/70',
  dinner: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
  snack: 'bg-stone-100 text-stone-600 border-stone-200/70',
}

export function PlanDetailPage({
  planId,
  canEdit,
  spaceName,
  onBack,
  onDeleted,
}: PlanDetailPageProps) {
  const [plan, setPlan] = useState<MealPlan | null>(null)
  const [dishes, setDishes] = useState<Dish[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [expandedGroceryKeys, setExpandedGroceryKeys] = useState<Record<string, boolean>>({})
  const [expandedDishIds, setExpandedDishIds] = useState<Record<string, boolean>>({})
  const [showAllDishIngredients, setShowAllDishIngredients] = useState(false)
  const [groceryFilter, setGroceryFilter] = useState<GroceryFilter>('all')
  const [mobileTab, setMobileTab] = useState<'menu' | 'shopping'>('menu')
  const [mobileDayFilter, setMobileDayFilter] = useState<number | 'all'>('all')
  const [shareMode, setShareMode] = useState<ShareMode | null>(null)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [pRes, dRes] = await Promise.all([api.getPlan(planId), api.listDishes()])
      setPlan(pRes.plan)
      setDishes(dRes.dishes || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载规划失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [planId])

  useEffect(() => {
    if (!plan?.title) return
    const prev = document.title
    document.title = `${plan.title} · MealCraft`
    return () => {
      document.title = prev
    }
  }, [plan?.title])

  const groupedByDay = useMemo(() => {
    if (!plan) return []
    const daySet = new Set<number>()
    plan.slots.forEach((s) => daySet.add(s.day_of_week))
    plan.items.forEach((it) => daySet.add(it.day_of_week))

    return Array.from(daySet)
      .sort((a, b) => a - b)
      .map((day) => {
        const meals = ALL_MEALS.map((meal) => {
          const items = plan.items.filter((i) => i.day_of_week === day && i.meal_type === meal)
          const hasSlot = plan.slots.some((s) => s.day_of_week === day && s.meal_type === meal)
          return { meal, items, hasSlot }
        }).filter((m) => m.items.length > 0 || m.hasSlot)
        return { day, meals }
      })
  }, [plan])

  const mobileVisibleDays = useMemo(() => {
    if (mobileDayFilter === 'all') return groupedByDay
    return groupedByDay.filter((d) => d.day === mobileDayFilter)
  }, [groupedByDay, mobileDayFilter])

  const groceries = plan?.groceries || []
  const ingredientCount = groceries.filter((g) => g.kind === 'ingredient').length
  const seasoningCount = groceries.filter((g) => g.kind === 'seasoning').length
  const checkedCount = groceries.filter((g) => g.checked).length
  const todoCount = groceries.length - checkedCount

  const filteredGroceries = useMemo(() => {
    if (groceryFilter === 'ingredient') return groceries.filter((g) => g.kind === 'ingredient')
    if (groceryFilter === 'seasoning') return groceries.filter((g) => g.kind === 'seasoning')
    if (groceryFilter === 'todo') return groceries.filter((g) => !g.checked)
    return groceries
  }, [groceries, groceryFilter])

  async function handleRegenerateAll() {
    if (!plan || !canEdit) return
    setBusy(true)
    try {
      const res = await api.regeneratePlan(plan.id)
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function handleRegenerateSlot(day: number, meal: MealType) {
    if (!plan || !canEdit) return
    setBusy(true)
    try {
      const res = await api.regeneratePlan(plan.id, { day_of_week: day, meal_type: meal })
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function persistItems(nextItems: PlanItem[]) {
    if (!plan || !canEdit) return
    setBusy(true)
    try {
      const res = await api.updatePlan(plan.id, { items: nextItems })
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function handleSwapDish(targetItem: PlanItem, newDishId: number) {
    if (!plan || !canEdit) return
    const next = plan.items.map((it) =>
      it.id === targetItem.id ? { ...it, dish_id: newDishId } : it
    )
    await persistItems(next)
  }

  async function handleChangeServings(targetItem: PlanItem, servings: number) {
    if (!plan || !canEdit) return
    const next = plan.items.map((it) =>
      it.id === targetItem.id ? { ...it, servings } : it
    )
    await persistItems(next)
  }

  async function handleRemoveItem(targetItem: PlanItem) {
    if (!plan || !canEdit) return
    const next = plan.items.filter((it) => it.id !== targetItem.id)
    await persistItems(next)
  }

  async function handleAddDishToSlot(day: number, meal: MealType) {
    if (!plan || !canEdit || dishes.length === 0) return
    const existingIds = new Set(
      plan.items.filter((i) => i.day_of_week === day && i.meal_type === meal).map((i) => i.dish_id)
    )
    const candidate = dishes.find((d) => !existingIds.has(d.id)) || dishes[0]
    const next: PlanItem[] = [
      ...plan.items,
      {
        day_of_week: day,
        meal_type: meal,
        dish_id: candidate.id,
        dish_name: candidate.name,
        category: candidate.category,
        servings: 1,
        position: plan.items.length,
      },
    ]
    await persistItems(next)
  }

  async function handleConfirm() {
    if (!plan || !canEdit) return
    setBusy(true)
    try {
      const res = await api.confirmPlan(plan.id)
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function handleReopen() {
    if (!plan || !canEdit) return
    setBusy(true)
    try {
      const res = await api.reopenPlan(plan.id)
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleGrocery(item: GroceryItem) {
    if (!plan || !canEdit) return
    const nextChecked = !item.checked
    setPlan({
      ...plan,
      groceries: (plan.groceries || []).map((g) =>
        g.key === item.key ? { ...g, checked: nextChecked } : g
      ),
    })
    await api.toggleGroceryCheck(plan.id, item.key, nextChecked)
  }

  async function handleDeletePlan() {
    if (!plan || !canEdit) return
    if (!window.confirm(`确定删除菜谱规划「${plan.title}」吗？`)) return
    await api.deletePlan(plan.id)
    onDeleted()
  }

  function handleCopyShoppingList() {
    if (!plan) return
    const ingList = groceries.filter((g) => g.kind === 'ingredient')
    const seaList = groceries.filter((g) => g.kind === 'seasoning')
    const lines: string[] = [`【${plan.title} · 采买清单】`, '']
    if (ingList.length > 0) {
      lines.push('🥬 食材：')
      for (const g of ingList) {
        const mark = g.checked ? '[x]' : '[ ]'
        const qtyStr = g.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
        lines.push(`${mark} ${g.name}：${qtyStr}`)
      }
      lines.push('')
    }
    if (seaList.length > 0) {
      lines.push('🧂 调料：')
      for (const g of seaList) {
        const mark = g.checked ? '[x]' : '[ ]'
        const qtyStr = g.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
        lines.push(`${mark} ${g.name}：${qtyStr}`)
      }
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  function toggleDishExpanded(key: string) {
    setExpandedDishIds((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  if (loading) {
    return <div className="text-center py-16 text-stone-400 text-sm">正在加载菜谱规划...</div>
  }
  if (error || !plan) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> 返回列表
        </button>
        <div className="p-5 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700">
          {error || '规划不存在'}
        </div>
      </div>
    )
  }

  const isDraft = plan.status === 'draft'
  const editableDraft = isDraft && canEdit
  const progressPct = groceries.length > 0 ? Math.round((checkedCount / groceries.length) * 100) : 0

  return (
    <div className="space-y-4">
      {/* ==================== DESKTOP TOP TOOLBAR ==================== */}
      <div className="hidden md:flex items-center justify-between gap-4 bg-white rounded-2xl border border-stone-200/90 px-4 py-3 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            title="返回规划列表"
            className="w-8 h-8 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center shrink-0 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-stone-900 truncate">{plan.title}</h1>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                  isDraft ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {isDraft ? (canEdit ? '草稿编辑中' : '草稿') : '已确认'}
              </span>
            </div>
            <div className="text-xs text-stone-500 flex items-center gap-2 mt-0.5 tabular-nums">
              {plan.start_date && <span>起始 {plan.start_date}</span>}
              {plan.start_date && <span>·</span>}
              <span>
                {groupedByDay.length} 天 · {plan.slots.length} 顿 · {plan.items.length} 道菜
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShareMode('image')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80 transition cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            分享图片
          </button>
          <button
            type="button"
            onClick={() => setShareMode('email')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white text-stone-700 hover:bg-stone-50 border border-stone-200 transition cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-amber-600" />
            发邮件
          </button>
          {!editableDraft && (
            <button
              type="button"
              onClick={() => setShowAllDishIngredients((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
                showAllDishIngredients
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              {showAllDishIngredients ? '收起配料' : '展开配料'}
            </button>
          )}
          {canEdit &&
            (isDraft ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRegenerateAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  整周随机
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  确认菜谱
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleReopen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                调整菜品
              </button>
            ))}
          {canEdit && (
            <button
              type="button"
              onClick={handleDeletePlan}
              title="删除该规划"
              className="p-1.5 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ==================== MOBILE COMPACT HEADER & MODE SWITCH ==================== */}
      <div className="md:hidden space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="w-8 h-8 rounded-xl bg-white border border-stone-200 text-stone-600 flex items-center justify-center shrink-0 active:bg-stone-100 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-bold text-stone-900 truncate">{plan.title}</h1>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                    isDraft ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {isDraft ? '草稿' : '已确认'}
                </span>
              </div>
              <div className="text-[11px] text-stone-500 tabular-nums">
                {groupedByDay.length}天 · {plan.slots.length}顿 · {plan.items.length}道菜
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShareMode('image')}
              title="生成共享图片"
              className="h-8 px-2.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/80 active:bg-amber-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              分享图
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleDeletePlan}
                title="删除"
                className="p-2 rounded-xl text-stone-400 active:text-red-600 active:bg-red-50 shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mobile Segmented Tab Switch: Menu vs Shopping List */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-stone-200/70">
          <button
            type="button"
            onClick={() => setMobileTab('menu')}
            className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mobileTab === 'menu'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5 text-amber-600" />
            每日菜单
            <span className="text-[11px] text-stone-400 tabular-nums">({plan.items.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('shopping')}
            className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mobileTab === 'shopping'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600'
            }`}
          >
            <ShoppingBasket className="w-3.5 h-3.5 text-emerald-600" />
            采买清单
            <span className="text-[11px] text-stone-400 tabular-nums">
              ({checkedCount}/{groceries.length})
            </span>
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="px-3.5 py-2 rounded-xl bg-sky-50 border border-sky-200/80 text-xs text-sky-800 flex items-center gap-2">
          <Eye className="w-3.5 h-3.5 shrink-0 text-sky-600" />
          <span>
            你在{spaceName ? `「${spaceName}」` : '当前空间'}为旁观（只读）权限，可浏览菜谱与复制采买清单。
          </span>
        </div>
      )}

      {/* ==================== DESKTOP SPLIT LAYOUT (Weekly Schedule + Sticky Grocery Panel) ==================== */}
      <div className="hidden md:grid md:grid-cols-12 gap-5 items-start">
        {/* Left: Compact Weekly Schedule Table */}
        <section className="md:col-span-7 xl:col-span-8 bg-white rounded-2xl border border-stone-200/90 overflow-hidden shadow-2xs">
          <div className="px-4 py-2.5 bg-stone-50/80 border-b border-stone-100 flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-700">
              {editableDraft ? '每周排菜表（实时同步右侧采买清单）' : '每周菜谱一览（点击菜品可查看配料）'}
            </span>
            <div className="flex items-center gap-3 text-[11px] text-stone-400">
              <span className="inline-flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> 荤
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> 素
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> 半荤
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="w-2 h-2 rounded-full bg-sky-500 inline-block" /> 汤
              </span>
            </div>
          </div>

          <div className="divide-y divide-stone-100">
            {groupedByDay.map(({ day, meals }) => {
              const dayDishTotal = meals.reduce((acc, m) => acc + m.items.length, 0)
              return (
                <div key={day} className="flex items-stretch hover:bg-stone-50/40 transition">
                  {/* Day Column */}
                  <div className="w-16 shrink-0 px-3 py-3 bg-stone-50/50 border-r border-stone-100 flex flex-col justify-center items-center">
                    <span className="text-sm font-bold text-stone-800">{DAY_LABELS[day]}</span>
                    <span className="text-[10px] text-stone-400 tabular-nums mt-0.5">
                      {dayDishTotal} 菜
                    </span>
                  </div>

                  {/* Meals Column */}
                  <div className="flex-1 min-w-0 divide-y divide-stone-100/80">
                    {meals.map(({ meal, items }) => (
                      <div key={meal} className="px-3.5 py-2.5 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0 mt-0.5 ${MEAL_BADGE[meal]}`}
                          >
                            {MEAL_LABELS[meal]}
                          </span>

                          {editableDraft ? (
                            <div className="flex-1 min-w-0 space-y-1.5">
                              {items.map((item) => (
                                <div
                                  key={
                                    item.id ??
                                    `${item.day_of_week}-${item.meal_type}-${item.dish_id}-${item.position}`
                                  }
                                  className="flex items-center gap-1.5"
                                >
                                  <select
                                    value={item.dish_id}
                                    disabled={busy}
                                    onChange={(e) => handleSwapDish(item, Number(e.target.value))}
                                    className="flex-1 min-w-0 h-8 text-xs font-medium text-stone-800 bg-stone-50/70 hover:bg-white focus:bg-white border border-stone-200 rounded-lg px-2 focus:outline-none focus:border-amber-500"
                                  >
                                    {dishes.map((d) => (
                                      <option key={d.id} value={d.id}>
                                        {d.name}（{d.category}）
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={item.servings}
                                    disabled={busy}
                                    onChange={(e) =>
                                      handleChangeServings(item, Number(e.target.value))
                                    }
                                    title="份数"
                                    className="w-16 h-8 text-xs bg-stone-50/70 border border-stone-200 rounded-lg px-1.5 text-stone-700 shrink-0"
                                  >
                                    {[0.5, 1, 1.5, 2, 3].map((sv) => (
                                      <option key={sv} value={sv}>
                                        {sv}份
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleRemoveItem(item)}
                                    title="移除这道菜"
                                    className="w-7 h-8 rounded-lg text-stone-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                              {items.length === 0 && (
                                <span className="text-xs text-stone-400">暂无菜品</span>
                              )}
                            </div>
                          ) : (
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex flex-wrap gap-1.5">
                                {items.map((item) => {
                                  const dKey = `${item.id ?? `${day}-${meal}-${item.dish_id}-${item.position}`}`
                                  const expanded = showAllDishIngredients || !!expandedDishIds[dKey]
                                  return (
                                    <button
                                      key={dKey}
                                      type="button"
                                      onClick={() => toggleDishExpanded(dKey)}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                                        expanded
                                          ? 'bg-amber-50/80 border-amber-300 text-stone-900'
                                          : 'bg-stone-50/80 border-stone-200/80 text-stone-800 hover:border-amber-300 hover:bg-white'
                                      }`}
                                    >
                                      <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${
                                          CATEGORY_DOT[item.category] || 'bg-stone-400'
                                        }`}
                                      />
                                      <span>{item.dish_name}</span>
                                      {item.servings !== 1 && (
                                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1 rounded">
                                          ×{item.servings}
                                        </span>
                                      )}
                                    </button>
                                  )
                                })}
                                {items.length === 0 && (
                                  <span className="text-xs text-stone-400 py-0.5">暂无菜品</span>
                                )}
                              </div>

                              {/* Compact inline ingredients for expanded dishes */}
                              {items.map((item) => {
                                const dKey = `${item.id ?? `${day}-${meal}-${item.dish_id}-${item.position}`}`
                                const expanded = showAllDishIngredients || !!expandedDishIds[dKey]
                                if (!expanded || !item.ingredients?.length) return null
                                return (
                                  <div
                                    key={`${dKey}-ing`}
                                    className="text-[11px] text-stone-500 bg-stone-50/90 rounded-lg px-2.5 py-1.5 leading-relaxed"
                                  >
                                    <span className="font-semibold text-stone-700 mr-1.5">
                                      {item.dish_name}:
                                    </span>
                                    {item.ingredients
                                      .map(
                                        (ing) =>
                                          `${ing.name} ${formatQty(ing.quantity * item.servings, ing.unit)}`
                                      )
                                      .join(' · ')}
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {editableDraft && (
                            <div className="flex items-center gap-1 shrink-0 pt-0.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRegenerateSlot(day, meal)}
                                title="这一顿换一换"
                                className="h-7 px-2 rounded-lg text-[11px] font-medium text-stone-500 hover:text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" /> 换
                              </button>
                              <button
                                type="button"
                                disabled={busy || dishes.length === 0}
                                onClick={() => handleAddDishToSlot(day, meal)}
                                title="加一道菜"
                                className="h-7 px-2 rounded-lg text-[11px] font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> 加
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Right: Sticky Live Shopping List Panel */}
        <aside className="md:col-span-5 xl:col-span-4 sticky top-20 bg-white rounded-2xl border border-stone-200/90 overflow-hidden shadow-2xs flex flex-col max-h-[calc(100vh-6.2rem)]">
          <div className="px-4 py-3 border-b border-stone-100 shrink-0 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <ShoppingBasket className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-stone-900 leading-tight">采买清单</h2>
                  <p className="text-[11px] text-stone-400 tabular-nums">
                    已备齐 {checkedCount} / {groceries.length} 项
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyShoppingList}
                disabled={groceries.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-40 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? '已复制' : '复制'}
              </button>
            </div>

            {groceries.length > 0 && (
              <div className="h-1 bg-stone-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}

            <GroceryFilterTabs
              filter={groceryFilter}
              onChange={setGroceryFilter}
              total={groceries.length}
              ingredientCount={ingredientCount}
              seasoningCount={seasoningCount}
              todoCount={todoCount}
            />
          </div>

          <div className="flex-1 overflow-y-auto">
            <CompactGroceryList
              items={filteredGroceries}
              canEdit={canEdit}
              expandedKeys={expandedGroceryKeys}
              onToggleExpand={(k) => setExpandedGroceryKeys((p) => ({ ...p, [k]: !p[k] }))}
              onToggleCheck={handleToggleGrocery}
            />
          </div>
        </aside>
      </div>

      {/* ==================== MOBILE TABBED LAYOUT ==================== */}
      <div className="md:hidden">
        {mobileTab === 'menu' ? (
          <div className="space-y-3">
            {/* Horizontal Day Filter Pills */}
            {groupedByDay.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setMobileDayFilter('all')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 transition cursor-pointer ${
                    mobileDayFilter === 'all'
                      ? 'bg-stone-900 text-white'
                      : 'bg-white border border-stone-200 text-stone-600'
                  }`}
                >
                  全部 ({groupedByDay.length}天)
                </button>
                {groupedByDay.map(({ day }) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setMobileDayFilter(day)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium shrink-0 transition cursor-pointer ${
                      mobileDayFilter === day
                        ? 'bg-amber-600 text-white'
                        : 'bg-white border border-stone-200 text-stone-600'
                    }`}
                  >
                    {DAY_LABELS[day]}
                  </button>
                ))}
              </div>
            )}

            {/* Compact Single-Layer Day Cards */}
            <div className="space-y-2.5">
              {mobileVisibleDays.map(({ day, meals }) => {
                const dayDishTotal = meals.reduce((acc, m) => acc + m.items.length, 0)
                return (
                  <div
                    key={day}
                    className="bg-white rounded-2xl border border-stone-200/90 overflow-hidden"
                  >
                    <div className="px-3.5 py-2 bg-stone-50/90 border-b border-stone-100 flex items-center justify-between">
                      <span className="text-sm font-bold text-stone-900">{DAY_LABELS[day]}</span>
                      <span className="text-[11px] text-stone-400 tabular-nums">
                        {dayDishTotal} 道菜
                      </span>
                    </div>

                    <div className="divide-y divide-stone-100">
                      {meals.map(({ meal, items }) => (
                        <div key={meal} className="px-3.5 py-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${MEAL_BADGE[meal]}`}
                            >
                              {MEAL_LABELS[meal]}
                            </span>
                            {editableDraft && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRegenerateSlot(day, meal)}
                                  className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-stone-100 text-stone-600 active:bg-stone-200 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RefreshCw className="w-3 h-3" /> 换
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || dishes.length === 0}
                                  onClick={() => handleAddDishToSlot(day, meal)}
                                  className="h-7 px-2.5 rounded-lg text-[11px] font-medium bg-amber-50 text-amber-800 active:bg-amber-100 inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" /> 加菜
                                </button>
                              </div>
                            )}
                          </div>

                          {editableDraft ? (
                            <div className="space-y-1.5">
                              {items.map((item) => (
                                <div
                                  key={
                                    item.id ??
                                    `${item.day_of_week}-${item.meal_type}-${item.dish_id}-${item.position}`
                                  }
                                  className="flex items-center gap-1.5"
                                >
                                  <select
                                    value={item.dish_id}
                                    disabled={busy}
                                    onChange={(e) => handleSwapDish(item, Number(e.target.value))}
                                    className="flex-1 min-w-0 h-9 text-xs font-medium text-stone-800 bg-stone-50 border border-stone-200 rounded-xl px-2.5 focus:outline-none focus:border-amber-500"
                                  >
                                    {dishes.map((d) => (
                                      <option key={d.id} value={d.id}>
                                        {d.name}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={item.servings}
                                    disabled={busy}
                                    onChange={(e) =>
                                      handleChangeServings(item, Number(e.target.value))
                                    }
                                    className="w-15 h-9 text-xs bg-stone-50 border border-stone-200 rounded-xl px-1.5 text-stone-700 shrink-0"
                                  >
                                    {[0.5, 1, 1.5, 2, 3].map((sv) => (
                                      <option key={sv} value={sv}>
                                        {sv}份
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleRemoveItem(item)}
                                    className="w-8 h-9 rounded-xl text-stone-400 active:text-red-600 active:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              ))}
                              {items.length === 0 && (
                                <p className="text-xs text-stone-400">暂无菜品</p>
                              )}
                            </div>
                          ) : (
                            <div className="divide-y divide-stone-100/80">
                              {items.map((item) => {
                                const dKey = `m-${item.id ?? `${day}-${meal}-${item.dish_id}-${item.position}`}`
                                const expanded = !!expandedDishIds[dKey]
                                const hasIngs = !!item.ingredients?.length
                                return (
                                  <div key={dKey} className="py-1.5 first:pt-0 last:pb-0">
                                    <button
                                      type="button"
                                      onClick={() => hasIngs && toggleDishExpanded(dKey)}
                                      className="w-full flex items-center justify-between gap-2 text-left py-0.5 cursor-pointer"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className={`w-2 h-2 rounded-full shrink-0 ${
                                            CATEGORY_DOT[item.category] || 'bg-stone-400'
                                          }`}
                                        />
                                        <span className="text-sm font-medium text-stone-900 truncate">
                                          {item.dish_name}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="text-[10px] text-stone-400">
                                          {item.category}
                                        </span>
                                        {item.servings !== 1 && (
                                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                            ×{item.servings}
                                          </span>
                                        )}
                                        {hasIngs &&
                                          (expanded ? (
                                            <ChevronUp className="w-3.5 h-3.5 text-stone-400" />
                                          ) : (
                                            <ChevronDown className="w-3.5 h-3.5 text-stone-300" />
                                          ))}
                                      </div>
                                    </button>
                                    {expanded && hasIngs && (
                                      <div className="mt-1 pl-4 text-xs text-stone-500 leading-relaxed">
                                        {item.ingredients!
                                          .map(
                                            (ing) =>
                                              `${ing.name} ${formatQty(ing.quantity * item.servings, ing.unit)}`
                                          )
                                          .join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                              {items.length === 0 && (
                                <p className="text-xs text-stone-400">暂无菜品</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          /* Mobile Shopping List View */
          <div className="bg-white rounded-2xl border border-stone-200/90 overflow-hidden">
            <div className="p-3.5 border-b border-stone-100 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-stone-800">
                  已备齐 {checkedCount} / {groceries.length} 项
                </span>
                <span className="text-emerald-700 font-semibold tabular-nums">{progressPct}%</span>
              </div>
              {groceries.length > 0 && (
                <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
              <GroceryFilterTabs
                filter={groceryFilter}
                onChange={setGroceryFilter}
                total={groceries.length}
                ingredientCount={ingredientCount}
                seasoningCount={seasoningCount}
                todoCount={todoCount}
              />
            </div>

            <CompactGroceryList
              items={filteredGroceries}
              canEdit={canEdit}
              expandedKeys={expandedGroceryKeys}
              onToggleExpand={(k) => setExpandedGroceryKeys((p) => ({ ...p, [k]: !p[k] }))}
              onToggleCheck={handleToggleGrocery}
              mobile
            />
          </div>
        )}
      </div>

      {/* ==================== MOBILE STICKY BOTTOM ACTION BAR ==================== */}
      <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 bg-white/95 backdrop-blur-md border-t border-stone-200/90 px-3 py-2 shadow-[0_-4px_14px_rgba(0,0,0,0.05)]">
        <div className="max-w-lg mx-auto flex items-center gap-2">
          {editableDraft ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleRegenerateAll}
                className="h-10 px-3 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                重新随机
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirm}
                className="flex-1 h-10 px-4 rounded-xl text-sm font-semibold bg-emerald-600 text-white active:bg-emerald-700 shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                确认菜谱
              </button>
              <button
                type="button"
                onClick={() => setMobileTab((t) => (t === 'menu' ? 'shopping' : 'menu'))}
                className="h-10 px-3 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 active:bg-amber-100 inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                {mobileTab === 'menu' ? (
                  <>
                    <ShoppingBasket className="w-3.5 h-3.5" />
                    清单
                  </>
                ) : (
                  <>
                    <CalendarDays className="w-3.5 h-3.5" />
                    菜单
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReopen}
                  className="h-10 px-3 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 active:bg-amber-100 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  调整菜品
                </button>
              )}
              <button
                type="button"
                onClick={() => setShareMode('image')}
                className="h-10 px-3 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-amber-600" />
                分享图
              </button>
              <button
                type="button"
                onClick={handleCopyShoppingList}
                disabled={groceries.length === 0}
                className="flex-1 h-10 px-4 rounded-xl text-sm font-semibold bg-stone-900 text-white active:bg-stone-800 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copied ? '已复制清单' : '复制采买清单'}
              </button>
            </>
          )}
        </div>
      </div>

      {shareMode && (
        <SharePlanModal
          plan={plan}
          spaceName={spaceName}
          initialMode={shareMode}
          onClose={() => setShareMode(null)}
        />
      )}
    </div>
  )
}

function GroceryFilterTabs({
  filter,
  onChange,
  total,
  ingredientCount,
  seasoningCount,
  todoCount,
}: {
  filter: GroceryFilter
  onChange: (f: GroceryFilter) => void
  total: number
  ingredientCount: number
  seasoningCount: number
  todoCount: number
}) {
  const tabs: { key: GroceryFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: total },
    { key: 'ingredient', label: '食材', count: ingredientCount },
    { key: 'seasoning', label: '调料', count: seasoningCount },
    { key: 'todo', label: '待买', count: todoCount },
  ]
  return (
    <div className="grid grid-cols-4 gap-1 p-0.5 rounded-xl bg-stone-100">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`py-1.5 rounded-lg text-[11px] font-medium transition cursor-pointer tabular-nums ${
            filter === t.key ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          {t.label} {t.count}
        </button>
      ))}
    </div>
  )
}

function CompactGroceryList({
  items,
  canEdit,
  expandedKeys,
  onToggleExpand,
  onToggleCheck,
  mobile,
}: {
  items: GroceryItem[]
  canEdit: boolean
  expandedKeys: Record<string, boolean>
  onToggleExpand: (key: string) => void
  onToggleCheck: (item: GroceryItem) => void
  mobile?: boolean
}) {
  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-stone-400">
        当前筛选下暂无采买项
      </div>
    )
  }
  return (
    <div className="divide-y divide-stone-100">
      {items.map((item) => {
        const expanded = !!expandedKeys[item.key]
        const qtyText = item.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
        return (
          <div key={item.key} className={item.checked ? 'bg-stone-50/70' : 'bg-white'}>
            <div
              className={`px-3.5 flex items-center gap-2.5 ${
                mobile ? 'py-2.5 min-h-[44px]' : 'py-2 min-h-[38px]'
              }`}
            >
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => onToggleCheck(item)}
                className={`rounded-md border flex items-center justify-center shrink-0 transition ${
                  mobile ? 'w-5 h-5' : 'w-4 h-4'
                } ${canEdit ? 'cursor-pointer' : 'cursor-default opacity-70'} ${
                  item.checked
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-stone-300 hover:border-amber-500 bg-white'
                }`}
              >
                {item.checked && <Check className={mobile ? 'w-3.5 h-3.5' : 'w-3 h-3'} />}
              </button>

              <button
                type="button"
                disabled={!canEdit}
                onClick={() => onToggleCheck(item)}
                className={`flex-1 min-w-0 text-left flex items-center gap-1.5 ${
                  canEdit ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded shrink-0 ${
                    item.kind === 'ingredient'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {item.kind === 'ingredient' ? '菜' : '料'}
                </span>
                <span
                  className={`text-sm font-medium truncate ${
                    item.checked ? 'line-through text-stone-400' : 'text-stone-800'
                  }`}
                >
                  {item.name}
                </span>
              </button>

              <span
                className={`text-xs sm:text-sm font-semibold tabular-nums shrink-0 ${
                  item.checked ? 'text-stone-400' : 'text-amber-700'
                }`}
              >
                {qtyText}
              </span>

              <button
                type="button"
                onClick={() => onToggleExpand(item.key)}
                title="查看来源菜品"
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 shrink-0 cursor-pointer"
              >
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {expanded && (
              <div className="px-10 pb-2.5 space-y-1">
                {item.sources.map((src, i) => (
                  <div
                    key={i}
                    className="text-[11px] text-stone-500 flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      {DAY_LABELS[src.day_of_week]} {MEAL_LABELS[src.meal_type]} · {src.dish_name}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {formatQty(src.quantity, src.unit)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
