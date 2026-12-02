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
import { canEditSpace, type MealPlan, type SlotConfig, type Space } from '../types'
import { PlanDetailPage } from './PlanDetailPage'

const SHORT_DAYS = [
  { day: 1, label: '一' },
  { day: 2, label: '二' },
  { day: 3, label: '三' },
  { day: 4, label: '四' },
  { day: 5, label: '五' },
  { day: 6, label: '六' },
  { day: 7, label: '日' },
]

interface PlannerPageProps {
  currentSpace: Space | null
  dishCount: number
  selectedPlanId: number | null
  onSelectPlan: (planId: number | null, options?: { replace?: boolean }) => void
  onGoToDishes: () => void
  onPlansChanged?: () => void
}

export function PlannerPage({
  currentSpace,
  dishCount,
  selectedPlanId,
  onSelectPlan,
  onGoToDishes,
  onPlansChanged,
}: PlannerPageProps) {
  const [plans, setPlans] = useState<MealPlan[]>([])
  const [loading, setLoading] = useState(true)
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
    onSelectPlan(res.plan.id)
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
          onSelectPlan(null)
          void loadPlans()
        }}
        onDeleted={() => {
          onSelectPlan(null, { replace: true })
          void loadPlans()
          onPlansChanged?.()
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-lg md:text-xl font-bold text-stone-900 tracking-tight truncate">
              {currentSpace ? `${currentSpace.name} · 菜谱规划` : '菜谱规划'}
            </h1>
            {plans.length > 0 && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-stone-200/80 text-stone-600 tabular-nums shrink-0">
                {plans.length}
              </span>
            )}
          </div>
          <p className="text-xs text-stone-500 mt-0.5 hidden sm:block">
            按星期与餐次一键排菜，实时统计一次性采买清单
          </p>
        </div>

        {writable && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="hidden md:inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 shadow-xs cursor-pointer shrink-0 transition"
          >
            <Plus className="w-4 h-4" />
            新建菜谱规划
          </button>
        )}
      </div>

      {!writable && currentSpace && (
        <div className="px-3.5 py-2 rounded-xl bg-sky-50 border border-sky-200/80 text-xs text-sky-800 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-sky-600" />
          <span>你在「{currentSpace.name}」为旁观（只读）权限，可查看菜单与复制采买清单。</span>
        </div>
      )}

      {writable && dishCount === 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900">
            <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
            <span>当前空间菜品库为空，先录入拿手菜或导入示例家常菜即可生成菜单。</span>
          </div>
          <button
            type="button"
            onClick={onGoToDishes}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 shrink-0 cursor-pointer"
          >
            去管理菜品库
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-stone-400 text-sm">正在加载菜谱规划...</div>
      ) : plans.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-10 text-center space-y-2.5">
          <CalendarDays className="w-9 h-9 text-stone-300 mx-auto" />
          <div className="font-semibold text-stone-700 text-sm">当前空间还没有菜谱规划</div>
          <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed">
            {writable
              ? '点击「新建菜谱规划」，自由勾选周一至周日与每日餐次，系统将自动配菜并生成采买汇总。'
              : '等待空间参与成员创建菜谱规划后，即可在这里查看并复制采买清单。'}
          </p>
        </div>
      ) : (
        <>
          {/* DESKTOP: Compact 2-3 column card grid */}
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {plans.map((plan) => {
              const confirmed = plan.status === 'confirmed'
              const daySet = new Set(plan.slots.map((s) => s.day_of_week))
              const uniqueNames = Array.from(new Set(plan.items.map((it) => it.dish_name)))
              return (
                <div
                  key={plan.id}
                  onClick={() => onSelectPlan(plan.id)}
                  className="group bg-white rounded-2xl border border-stone-200/90 hover:border-amber-300 hover:shadow-md transition cursor-pointer overflow-hidden flex flex-col justify-between"
                >
                  <div
                    className={`h-1 w-full ${confirmed ? 'bg-emerald-500' : 'bg-amber-400'}`}
                  />
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-stone-900 text-[15px] leading-snug truncate group-hover:text-amber-700 transition">
                            {plan.title}
                          </h3>
                          <div className="flex items-center gap-1.5 mt-1 text-[11px] text-stone-500">
                            <span
                              className={`inline-flex items-center gap-1 font-medium px-1.5 py-0.5 rounded-md ${
                                confirmed
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {confirmed ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              {confirmed ? '已确认' : '草稿'}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {plan.slots.length} 顿 / {plan.items.length} 道菜
                            </span>
                          </div>
                        </div>
                        {writable && (
                          <button
                            type="button"
                            onClick={(e) => handleDelete(e, plan)}
                            title="删除规划"
                            className="p-1.5 rounded-lg text-stone-300 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* 7-day coverage strip */}
                      <div className="grid grid-cols-7 gap-1">
                        {SHORT_DAYS.map(({ day, label }) => {
                          const on = daySet.has(day)
                          return (
                            <div
                              key={day}
                              className={`h-6 rounded-md text-[11px] font-medium flex items-center justify-center ${
                                on
                                  ? confirmed
                                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80'
                                    : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80'
                                  : 'bg-stone-50 text-stone-300'
                              }`}
                            >
                              {label}
                            </div>
                          )
                        })}
                      </div>

                      {/* Clean dish summary line */}
                      <p className="text-xs text-stone-500 line-clamp-2 leading-relaxed">
                        {uniqueNames.length > 0 ? uniqueNames.join(' · ') : '暂无菜品'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-stone-100 text-[11px] text-stone-400">
                      <span className="tabular-nums">
                        {plan.start_date || plan.created_at.slice(0, 10)}
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-medium text-amber-700 group-hover:translate-x-0.5 transition">
                        打开详情 <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* MOBILE: Ultra-compact single-column list cards */}
          <div className="md:hidden space-y-2.5">
            {plans.map((plan) => {
              const confirmed = plan.status === 'confirmed'
              const daySet = new Set(plan.slots.map((s) => s.day_of_week))
              const uniqueNames = Array.from(new Set(plan.items.map((it) => it.dish_name)))
              return (
                <div
                  key={plan.id}
                  onClick={() => onSelectPlan(plan.id)}
                  className="bg-white rounded-2xl border border-stone-200/90 active:scale-[0.99] transition cursor-pointer overflow-hidden flex"
                >
                  <div
                    className={`w-1 shrink-0 ${confirmed ? 'bg-emerald-500' : 'bg-amber-400'}`}
                  />
                  <div className="flex-1 min-w-0 px-3.5 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-bold text-stone-900 text-[15px] truncate">
                          {plan.title}
                        </h3>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${
                            confirmed
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {confirmed ? '已确认' : '草稿'}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {writable && (
                          <button
                            type="button"
                            onClick={(e) => handleDelete(e, plan)}
                            title="删除"
                            className="p-1.5 rounded-lg text-stone-300 active:text-red-600 active:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <ChevronRight className="w-4 h-4 text-stone-400" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {SHORT_DAYS.map(({ day, label }) => {
                          const on = daySet.has(day)
                          return (
                            <span
                              key={day}
                              className={`w-5 h-5 rounded text-[10px] font-semibold flex items-center justify-center ${
                                on
                                  ? confirmed
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                  : 'bg-stone-100 text-stone-300'
                              }`}
                            >
                              {label}
                            </span>
                          )
                        })}
                      </div>
                      <span className="text-[11px] text-stone-400 tabular-nums shrink-0">
                        {plan.slots.length}顿 · {plan.items.length}菜
                      </span>
                    </div>

                    <p className="text-xs text-stone-500 truncate">
                      {uniqueNames.length > 0 ? uniqueNames.join(' · ') : '暂无菜品'}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Mobile Sticky Bottom Action Bar */}
      {writable && (
        <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-4 py-2 bg-gradient-to-t from-[#faf8f5] via-[#faf8f5]/95 to-transparent pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="w-full h-11 rounded-2xl bg-amber-600 hover:bg-amber-700 active:scale-[0.98] text-white font-semibold text-sm shadow-lg shadow-amber-600/25 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              新建菜谱规划
            </button>
          </div>
        </div>
      )}

      {showCreate && writable && (
        <PlanCreateModal onClose={() => setShowCreate(false)} onCreate={handleCreatePlan} />
      )}
    </div>
  )
}
