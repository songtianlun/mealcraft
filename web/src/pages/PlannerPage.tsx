import { useEffect, useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { api } from '../api/client'
import { PlanCreateModal } from '../components/PlanCreateModal'
import {
  DAY_LABELS,
  MEAL_LABELS,
  canEditSpace,
  type MealPlan,
  type SlotConfig,
  type Space,
} from '../types'
import { PlanDetailPage } from './PlanDetailPage'

interface PlannerPageProps {
  currentSpace: Space | null
  dishCount: number
  onGoToDishes: () => void
  onPlansChanged?: () => void
}

export function PlannerPage({
  currentSpace,
  dishCount,
  onGoToDishes,
  onPlansChanged,
}: PlannerPageProps) {
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const writable = canEditSpace(currentSpace)

  async function loadPlans() {
    setLoading(true)
    try {
      const res = await api.listPlans()
      setPlans(res.plans || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setSelectedPlanId(null)
    void loadPlans()
  }, [currentSpace?.id])

  async function handleCreatePlan(payload: {
    title: string
    start_date?: string
    slots: SlotConfig[]
  }) {
    const res = await api.createPlan(payload)
    await loadPlans()
    onPlansChanged?.()
    setSelectedPlanId(res.plan.id)
  }

  async function handleDelete(e: React.MouseEvent, plan: MealPlan) {
    e.stopPropagation()
    if (!window.confirm(`确定删除菜谱规划「${plan.title}」吗？`)) return
    await api.deletePlan(plan.id)
    await loadPlans()
    onPlansChanged?.()
  }

  if (selectedPlanId !== null) {
    return (
      <PlanDetailPage
        planId={selectedPlanId}
        canEdit={writable}
        spaceName={currentSpace?.name}
        onBack={() => {
          setSelectedPlanId(null)
          void loadPlans()
        }}
        onDeleted={() => {
          setSelectedPlanId(null)
          void loadPlans()
          onPlansChanged?.()
        }}
      />
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-stone-900 tracking-tight">
            {currentSpace ? `${currentSpace.name} · 菜谱规划` : '菜谱规划'}
          </h1>
          <p className="text-xs md:text-sm text-stone-500 mt-0.5">
            按星期与餐次一键生成每周菜单，确认后自动统计采买所需的全部食材与调料
          </p>
        </div>

        {/* Desktop primary CTA */}
        {writable && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="hidden md:inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 shadow-xs cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            新建菜谱规划
          </button>
        )}
      </div>

      {!writable && currentSpace && (
        <div className="px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs sm:text-sm text-sky-800 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-sky-600" />
          <span>你在「{currentSpace.name}」为旁观（只读）权限，可查看菜单与复制采买清单。</span>
        </div>
      )}

      {writable && dishCount === 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>当前空间菜品库为空，请先去录入几道常做的菜（或一键导入示例家常菜），再生成菜谱。</span>
          </div>
          <button
            type="button"
            onClick={onGoToDishes}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 shrink-0 cursor-pointer"
          >
            去管理菜品库
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-stone-400 text-sm">正在加载菜谱规划...</div>
      ) : plans.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-10 md:p-12 text-center space-y-3">
          <CalendarDays className="w-10 h-10 text-stone-300 mx-auto" />
          <div className="font-medium text-stone-700">当前空间还没有菜谱规划</div>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            {writable
              ? '点击「新建菜谱规划」，自由勾选周一到周日以及每一天的早/午/晚餐，系统会自动配菜并统计一次性采买清单。'
              : '等待空间参与成员创建菜谱规划后，即可在这里查看并复制采买清单。'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
          {plans.map((plan) => {
            const uniqueDays = Array.from(new Set(plan.slots.map((s) => s.day_of_week))).sort(
              (a, b) => a - b
            )
            const previewDishes = plan.items.slice(0, 6)
            return (
              <div
                key={plan.id}
                onClick={() => setSelectedPlanId(plan.id)}
                className="bg-white rounded-2xl border border-stone-200/80 p-4 md:p-5 hover:shadow-md hover:border-amber-300 active:scale-[0.99] transition cursor-pointer flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-stone-900 text-base">{plan.title}</h3>
                        {plan.status === 'confirmed' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" /> 已确认
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            <Clock className="w-3 h-3" /> 草稿
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 mt-1">
                        {uniqueDays.map((d) => DAY_LABELS[d]).join('、')} · 共 {plan.slots.length} 顿 ·{' '}
                        {plan.items.length} 道菜
                      </div>
                    </div>

                    {writable && (
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, plan)}
                        title="删除"
                        className="p-2 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {previewDishes.map((it, idx) => (
                      <span
                        key={idx}
                        className="text-xs px-2.5 py-1 rounded-lg bg-stone-100 text-stone-700"
                      >
                        <span className="text-stone-400 mr-1">
                          {DAY_LABELS[it.day_of_week]}
                          {MEAL_LABELS[it.meal_type].slice(0, 1)}
                        </span>
                        {it.dish_name}
                      </span>
                    ))}
                    {plan.items.length > previewDishes.length && (
                      <span className="text-xs px-2 py-1 text-stone-400">
                        +{plan.items.length - previewDishes.length} 道菜
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs text-stone-500">
                  <span>
                    {plan.start_date ? `起始：${plan.start_date}` : `创建于 ${plan.created_at.slice(0, 10)}`}
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-medium text-amber-700">
                    查看菜单与采买清单 <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Mobile Sticky Bottom Action Bar (above TabBar) */}
      {writable && (
        <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-4 py-2.5 bg-gradient-to-t from-[#faf8f5] via-[#faf8f5]/95 to-transparent pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="w-full h-12 rounded-2xl bg-amber-600 hover:bg-amber-700 active:scale-[0.98] text-white font-semibold text-sm shadow-lg shadow-amber-600/25 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              新建菜谱规划
            </button>
          </div>
        </div>
      )}

      {showCreate && writable && (
        <PlanCreateModal
          onClose={() => setShowCreate(false)}
          onCreate={handleCreatePlan}
        />
      )}
    </div>
  )
}
