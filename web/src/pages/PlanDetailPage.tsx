import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  Plus,
  RefreshCw,
  ShoppingBasket,
  Trash2,
} from 'lucide-react'
import { api } from '../api/client'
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
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const shoppingRef = useRef<HTMLElement | null>(null)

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

  const groceries = plan?.groceries || []
  const ingredientGroceries = groceries.filter((g) => g.kind === 'ingredient')
  const seasoningGroceries = groceries.filter((g) => g.kind === 'seasoning')
  const checkedCount = groceries.filter((g) => g.checked).length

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

  function scrollToShopping() {
    shoppingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function handleCopyShoppingList() {
    if (!plan) return
    const lines: string[] = [`【${plan.title} · 采买清单】`, '']
    if (ingredientGroceries.length > 0) {
      lines.push('🥬 食材：')
      for (const g of ingredientGroceries) {
        const mark = g.checked ? '[x]' : '[ ]'
        const qtyStr = g.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
        lines.push(`${mark} ${g.name}：${qtyStr}`)
      }
      lines.push('')
    }
    if (seasoningGroceries.length > 0) {
      lines.push('🧂 调料：')
      for (const g of seasoningGroceries) {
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
        <div className="p-6 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700">
          {error || '规划不存在'}
        </div>
      </div>
    )
  }

  const isDraft = plan.status === 'draft'
  const editableDraft = isDraft && canEdit

  return (
    <div className="space-y-5 md:space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4 bg-white rounded-2xl border border-stone-200/80 p-4 md:p-5">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-amber-700 py-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> 返回规划列表
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleDeletePlan}
                title="删除该规划"
                className="md:hidden p-2 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-2xl font-bold text-stone-900">{plan.title}</h1>
            <span
              className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                isDraft ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isDraft ? (canEdit ? '草稿 · 可调整菜品' : '草稿') : '已确认菜谱'}
            </span>
          </div>
          <p className="text-xs text-stone-500">
            {plan.start_date ? `起始：${plan.start_date} · ` : ''}
            共 {groupedByDay.length} 天 · {plan.items.length} 道菜 · {groceries.length} 项食材调料
          </p>
        </div>

        {/* Desktop Actions */}
        {canEdit && (
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {isDraft ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRegenerateAll}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
                  整周重新随机
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  确认菜谱
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleReopen}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
              >
                <Edit3 className="w-4 h-4" />
                调整菜品
              </button>
            )}
            <button
              type="button"
              onClick={handleDeletePlan}
              title="删除该规划"
              className="p-2 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {!canEdit && (
        <div className="px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs sm:text-sm text-sky-800 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-sky-600" />
          <span>
            你在{spaceName ? `「${spaceName}」` : '当前空间'}为旁观（只读）权限，可浏览菜谱与复制采买清单。
          </span>
        </div>
      )}

      {/* Section 1: Daily Meal Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base md:text-lg font-semibold text-stone-900">
            {editableDraft ? '菜品预览与调整' : '每日菜谱安排'}
          </h2>
          {editableDraft && (
            <span className="hidden sm:inline text-xs text-stone-500">
              可随时「换一换」或下拉替换任意菜品，满意后点击「确认菜谱」
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
          {groupedByDay.map(({ day, meals }) => (
            <div
              key={day}
              className="bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-2xs"
            >
              <div className="px-4 py-3 bg-stone-50/90 border-b border-stone-100 flex items-center justify-between">
                <span className="font-bold text-stone-900">{DAY_LABELS[day]}</span>
                <span className="text-xs text-stone-500">
                  {meals.reduce((acc, m) => acc + m.items.length, 0)} 道菜
                </span>
              </div>

              <div className="divide-y divide-stone-100">
                {meals.map(({ meal, items }) => (
                  <div key={meal} className="p-3.5 md:p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800">
                        {MEAL_LABELS[meal]}
                      </span>
                      {editableDraft && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRegenerateSlot(day, meal)}
                            className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-stone-100 text-stone-600 active:bg-stone-200 hover:text-amber-700 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> 换一换
                          </button>
                          <button
                            type="button"
                            disabled={busy || dishes.length === 0}
                            onClick={() => handleAddDishToSlot(day, meal)}
                            className="inline-flex items-center gap-0.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 active:bg-amber-100 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" /> 加菜
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      {items.map((item) => (
                        <div
                          key={
                            item.id ??
                            `${item.day_of_week}-${item.meal_type}-${item.dish_id}-${item.position}`
                          }
                          className="rounded-xl bg-stone-50/80 border border-stone-200/60 p-2.5 md:px-3 md:py-2.5"
                        >
                          {editableDraft ? (
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <select
                                value={item.dish_id}
                                disabled={busy}
                                onChange={(e) => handleSwapDish(item, Number(e.target.value))}
                                className="w-full sm:flex-1 h-10 sm:h-9 text-sm font-medium text-stone-800 bg-white border border-stone-200 rounded-xl sm:rounded-lg px-3 sm:px-2.5 focus:outline-none focus:border-amber-500"
                              >
                                {dishes.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}（{d.category}）
                                  </option>
                                ))}
                              </select>
                              <div className="flex items-center justify-between sm:justify-end gap-2">
                                <select
                                  value={item.servings}
                                  disabled={busy}
                                  onChange={(e) => handleChangeServings(item, Number(e.target.value))}
                                  title="份数倍率"
                                  className="h-9 sm:w-20 flex-1 sm:flex-none text-xs bg-white border border-stone-200 rounded-xl sm:rounded-lg px-2.5 text-stone-700"
                                >
                                  {[0.5, 1, 1.5, 2, 3].map((sv) => (
                                    <option key={sv} value={sv}>
                                      {sv} 份
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRemoveItem(item)}
                                  className="h-9 px-2.5 sm:px-1.5 rounded-xl sm:rounded-lg text-stone-400 hover:text-red-600 bg-white sm:bg-transparent border border-stone-200 sm:border-0 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-stone-900 text-sm">
                                  {item.dish_name}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-stone-200 text-stone-600">
                                    {item.category}
                                  </span>
                                  {item.servings !== 1 && (
                                    <span className="text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                                      ×{item.servings} 份
                                    </span>
                                  )}
                                </div>
                              </div>
                              {item.ingredients && item.ingredients.length > 0 && (
                                <div className="text-xs text-stone-500 leading-relaxed">
                                  {item.ingredients
                                    .map(
                                      (ing) =>
                                        `${ing.name} ${formatQty(ing.quantity * item.servings, ing.unit)}`
                                    )
                                    .join(' · ')}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {items.length === 0 && (
                        <p className="text-xs text-stone-400 py-1">该顿暂无菜品</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Aggregated Grocery & Seasoning Shopping List */}
      <section
        ref={shoppingRef}
        className="scroll-mt-16 bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-xs"
      >
        <div className="p-4 md:p-5 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <ShoppingBasket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-bold text-stone-900">一次性采买食材汇总</h2>
              <p className="text-xs text-stone-500">
                已合并全部菜品用量 · 已备齐 {checkedCount} / {groceries.length} 项
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyShoppingList}
            disabled={groceries.length === 0}
            className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-40 cursor-pointer shrink-0"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? '已复制清单' : '复制采买清单'}
          </button>
        </div>

        {/* Progress Bar */}
        {groceries.length > 0 && (
          <div className="h-1.5 bg-stone-100">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.round((checkedCount / groceries.length) * 100)}%` }}
            />
          </div>
        )}

        {groceries.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-400">
            当前菜谱中的菜品暂未录入食材信息
          </div>
        ) : (
          <div className="p-4 md:p-5 grid grid-cols-1 lg:grid-cols-2 gap-5 md:gap-6">
            <GroceryGroup
              title="食材清单"
              badge="主副食材"
              badgeClass="bg-emerald-50 text-emerald-700"
              items={ingredientGroceries}
              canEdit={canEdit}
              expandedKeys={expandedKeys}
              onToggleExpand={(k) => setExpandedKeys((p) => ({ ...p, [k]: !p[k] }))}
              onToggleCheck={handleToggleGrocery}
            />
            <GroceryGroup
              title="调料清单"
              badge="油盐酱醋"
              badgeClass="bg-amber-50 text-amber-800"
              items={seasoningGroceries}
              canEdit={canEdit}
              expandedKeys={expandedKeys}
              onToggleExpand={(k) => setExpandedKeys((p) => ({ ...p, [k]: !p[k] }))}
              onToggleCheck={handleToggleGrocery}
            />
          </div>
        )}
      </section>

      {/* Mobile Sticky Bottom Action Bar (above Bottom TabBar) */}
      <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 bg-white/95 backdrop-blur-md border-t border-stone-200/90 px-3 py-2 shadow-[0_-4px_14px_rgba(0,0,0,0.05)]">
        <div className="max-w-lg mx-auto flex items-center gap-2">
          {editableDraft ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleRegenerateAll}
                className="h-11 px-3 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
                重新随机
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirm}
                className="flex-1 h-11 px-4 rounded-xl text-sm font-semibold bg-emerald-600 text-white active:bg-emerald-700 shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                确认菜谱
              </button>
              <button
                type="button"
                onClick={scrollToShopping}
                className="h-11 px-3 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 active:bg-amber-100 inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                <ShoppingBasket className="w-4 h-4" />
                清单
              </button>
            </>
          ) : (
            <>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReopen}
                  className="h-11 px-3.5 rounded-xl text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 active:bg-amber-100 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  调整菜品
                </button>
              )}
              <button
                type="button"
                onClick={scrollToShopping}
                className="h-11 px-3 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                <ShoppingBasket className="w-4 h-4 text-emerald-600" />
                {checkedCount}/{groceries.length}
              </button>
              <button
                type="button"
                onClick={handleCopyShoppingList}
                disabled={groceries.length === 0}
                className="flex-1 h-11 px-4 rounded-xl text-sm font-semibold bg-stone-900 text-white active:bg-stone-800 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copied ? '已复制' : '复制采买清单'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function GroceryGroup({
  title,
  badge,
  badgeClass,
  items,
  canEdit,
  expandedKeys,
  onToggleExpand,
  onToggleCheck,
}: {
  title: string
  badge: string
  badgeClass: string
  items: GroceryItem[]
  canEdit: boolean
  expandedKeys: Record<string, boolean>
  onToggleExpand: (key: string) => void
  onToggleCheck: (item: GroceryItem) => void
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-stone-900">{title}</h3>
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${badgeClass}`}>
            {badge} · {items.length}
          </span>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-stone-400 py-3">无此类别项目</p>
      ) : (
        <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-xl overflow-hidden">
          {items.map((item) => {
            const expanded = !!expandedKeys[item.key]
            const qtyText = item.totals.map((t) => formatQty(t.quantity, t.unit)).join(' + ')
            return (
              <div key={item.key} className={item.checked ? 'bg-stone-50/70' : 'bg-white'}>
                <div className="px-3.5 py-3 md:py-2.5 flex items-center gap-3 min-h-[48px]">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onToggleCheck(item)}
                    className={`w-6 h-6 md:w-5 md:h-5 rounded-lg md:rounded-md border flex items-center justify-center shrink-0 transition ${
                      canEdit ? 'cursor-pointer' : 'cursor-default opacity-70'
                    } ${
                      item.checked
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-stone-300 hover:border-amber-500 bg-white'
                    }`}
                  >
                    {item.checked && <Check className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                  </button>

                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onToggleCheck(item)}
                    className={`flex-1 text-left text-sm font-medium py-0.5 ${
                      canEdit ? 'cursor-pointer' : 'cursor-default'
                    } ${item.checked ? 'line-through text-stone-400' : 'text-stone-800'}`}
                  >
                    {item.name}
                  </button>

                  <span
                    className={`text-sm font-semibold tabular-nums ${
                      item.checked ? 'text-stone-400' : 'text-amber-700'
                    }`}
                  >
                    {qtyText}
                  </span>

                  <button
                    type="button"
                    onClick={() => onToggleExpand(item.key)}
                    title="查看来源菜品"
                    className="p-2 md:p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                  >
                    {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>

                {expanded && (
                  <div className="px-12 pb-3 space-y-1">
                    {item.sources.map((src, i) => (
                      <div key={i} className="text-xs text-stone-500 flex items-center justify-between">
                        <span>
                          {DAY_LABELS[src.day_of_week]} {MEAL_LABELS[src.meal_type]} · {src.dish_name}
                        </span>
                        <span className="tabular-nums">{formatQty(src.quantity, src.unit)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
