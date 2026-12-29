import { useEffect, useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react'
import { api } from '../api/client'
import { PlanCreateModal } from '../components/PlanCreateModal'
import { Callout, EmptyState, Fab, LoadingBlock, PageHeader } from '../components/ui'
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
    <div className="space-y-5 md:space-y-6">
      <PageHeader
        title="菜谱规划"
        subtitle="按星期与餐次一键排菜，自动汇总采买清单"
        badge={
          plans.length > 0 && (
            <span className="chip bg-stone-200/70 text-stone-600 tabular-nums">{plans.length}</span>
          )
        }
        actions={
          writable && (
            <button type="button" onClick={() => setShowCreate(true)} className="btn btn-primary">
              <Plus className="w-4 h-4" />
              新建规划
            </button>
          )
        }
      />

      {!writable && currentSpace && (
        <Callout tone="readonly">
          你在「{currentSpace.name}」为旁观（只读）权限，可查看菜单与复制采买清单。
        </Callout>
      )}

      {writable && dishCount === 0 && (
        <Callout
          tone="info"
          action={
            <button type="button" onClick={onGoToDishes} className="btn btn-sm btn-primary shadow-none shrink-0">
              去添加
            </button>
          }
        >
          还没有自己做的菜品，先录入拿手菜或导入示例菜，才能自动生成菜单。
        </Callout>
      )}

      {loading ? (
        <LoadingBlock label="正在加载菜谱规划..." />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="w-7 h-7" />}
          title="还没有菜谱规划"
          description={
            writable
              ? '选择一周中需要做饭的日子与餐次，系统会自动配菜并生成采买清单。'
              : '等待空间成员创建菜谱规划后，即可在这里查看并复制采买清单。'
          }
          action={
            writable && (
              <button type="button" onClick={() => setShowCreate(true)} className="btn btn-primary">
                <Plus className="w-4 h-4" />
                新建规划
              </button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4">
          {plans.map((plan) => {
            const confirmed = plan.status === 'confirmed'
            const daySet = new Set(plan.slots.map((s) => s.day_of_week))
            const uniqueNames = Array.from(new Set(plan.items.map((it) => it.dish_name)))
            return (
              <div
                key={plan.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectPlan(plan.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSelectPlan(plan.id)
                }}
                className="group card p-4 md:p-5 flex flex-col gap-4 cursor-pointer transition hover:shadow-[var(--shadow-float)] hover:-translate-y-0.5 active:translate-y-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-stone-900 text-base leading-snug truncate">
                      {plan.title}
                    </h3>
                    <div className="flex items-center gap-2 mt-1.5 text-xs text-stone-500">
                      <span
                        className={`chip ${
                          confirmed ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700'
                        }`}
                      >
                        {confirmed ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {confirmed ? '已确认' : '草稿'}
                      </span>
                      <span className="tabular-nums">
                        {plan.slots.length} 顿 · {plan.items.length} 道菜
                      </span>
                    </div>
                  </div>
                  {writable && (
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, plan)}
                      title="删除规划"
                      className="btn-icon w-8 h-8 text-stone-300 hover:text-red-600 hover:bg-red-50 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {SHORT_DAYS.map(({ day, label }) => {
                    const on = daySet.has(day)
                    return (
                      <div
                        key={day}
                        className={`h-7 rounded-lg text-xs font-medium flex items-center justify-center ${
                          on
                            ? confirmed
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-brand-100 text-brand-700'
                            : 'bg-stone-50 text-stone-300'
                        }`}
                      >
                        {label}
                      </div>
                    )
                  })}
                </div>

                <p className="text-sm text-stone-500 line-clamp-2 leading-relaxed flex-1">
                  {uniqueNames.length > 0 ? uniqueNames.join(' · ') : '暂无菜品'}
                </p>

                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span className="tabular-nums">{plan.start_date || plan.created_at.slice(0, 10)}</span>
                  <span className="inline-flex items-center gap-0.5 font-medium text-stone-500 group-hover:text-brand-600 transition">
                    查看详情
                    <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {writable && (
        <Fab icon={<Plus className="w-5 h-5" />} label="新建规划" onClick={() => setShowCreate(true)} />
      )}

      {showCreate && writable && (
        <PlanCreateModal onClose={() => setShowCreate(false)} onCreate={handleCreatePlan} />
      )}
    </div>
  )
}
