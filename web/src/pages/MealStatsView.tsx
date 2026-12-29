import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BarChart3, ChevronDown, ChevronRight, ShoppingBag, Store } from 'lucide-react'
import { api } from '../api/client'
import { DishDetailSheet } from '../components/DishDetailSheet'
import { MemberAvatar } from '../components/MemberAvatar'
import { SOURCE_SERIES, SourceTrendChart, type TrendBucket } from '../components/SourceTrendChart'
import { Callout, EmptyState, LoadingBlock } from '../components/ui'
import { DISH_CATEGORIES, MEAL_LABELS, isTakeout, type DishStat, type MealStats } from '../types'
import { CATEGORY_DOT, CATEGORY_TINT } from '../utils/category'
import {
  addDays,
  addMonths,
  agoLabel,
  diffDays,
  endOfMonth,
  formatDay,
  formatMonthDayWeek,
  getTodayString,
  parseYMD,
  startOfMonth,
  startOfWeek,
} from '../utils/date'
import type { DinerMember } from '../utils/diners'
import { MEAL_META } from '../utils/mealMeta'

type Preset = '7d' | '30d' | '90d' | 'year' | 'all' | 'custom'

const PRESETS: { key: Preset; label: string }[] = [
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: '90d', label: '近 90 天' },
  { key: 'year', label: '今年' },
  { key: 'all', label: '全部' },
  { key: 'custom', label: '自定义' },
]

const TOP_DISHES = 8

interface RangeChoice {
  preset: Preset
  from: string
  to: string
}

// Kept while the app is open, so coming back from a day doesn't reset the range.
let lastRange: RangeChoice | null = null

function presetFrom(preset: Preset, today: string): string {
  if (preset === '7d') return addDays(today, -6)
  if (preset === '90d') return addDays(today, -89)
  if (preset === 'year') return `${today.slice(0, 4)}-01-01`
  return addDays(today, -29)
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—'
}

/** Groups days into columns: by day up to a month, by week up to half a year, then by month. */
function toBuckets(daily: MealStats['daily'], from: string, to: string): { unit: string; buckets: TrendBucket[] } {
  const span = diffDays(to, from) + 1
  const unit = span <= 31 ? '天' : span <= 184 ? '周' : '月'
  const startOf = (d: string) => (unit === '天' ? d : unit === '周' ? startOfWeek(d) : startOfMonth(d))
  const next = (d: string) => (unit === '天' ? addDays(d, 1) : unit === '周' ? addDays(d, 7) : addMonths(d, 1))
  const manyYears = from.slice(0, 4) !== to.slice(0, 4)

  const byKey = new Map<string, TrendBucket>()
  for (let d = startOf(from); d <= to; d = next(d)) {
    // The first and last column only cover the part inside the range.
    const first = d < from ? from : d
    const date = parseYMD(first)
    const md = `${date.getMonth() + 1}/${date.getDate()}`
    const end = unit === '周' ? addDays(d, 6) : endOfMonth(d)
    byKey.set(d, {
      key: d,
      tick:
        unit === '月' ? (manyYears ? `${d.slice(2, 4)}/${date.getMonth() + 1}` : `${date.getMonth() + 1}月`) : md,
      title:
        unit === '天'
          ? formatMonthDayWeek(d)
          : unit === '周'
          ? `${formatDay(first)} – ${formatDay(end > to ? to : end)}`
          : `${date.getFullYear()}年${date.getMonth() + 1}月`,
      homemade: 0,
      takeout: 0,
      unlinked: 0,
    })
  }
  for (const day of daily) {
    const b = byKey.get(startOf(day.date))
    if (!b) continue
    b.homemade += day.homemade
    b.takeout += day.takeout
    b.unlinked += day.unlinked
  }
  return { unit, buckets: Array.from(byKey.values()) }
}

export function MealStatsView({
  members,
  meId,
  switcher,
  onOpenDay,
}: {
  members: DinerMember[]
  meId: number
  switcher: ReactNode
  onOpenDay: (date: string) => void
}) {
  const today = getTodayString()
  const [range, setRange] = useState<RangeChoice>(
    () => lastRange ?? { preset: '30d', from: presetFrom('30d', today), to: today }
  )
  const [diner, setDiner] = useState<number | null>(null)
  // The stats on screen together with the range they belong to; kept (dimmed) while the next one loads.
  const [shown, setShown] = useState<{ stats: MealStats; from: string; to: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [allDishes, setAllDishes] = useState(false)
  const [openDishId, setOpenDishId] = useState<number | null>(null)

  const from = range.preset === 'custom' ? range.from : range.preset === 'all' ? '' : presetFrom(range.preset, today)
  const to = range.preset === 'custom' ? range.to : today

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    api
      .mealStats({ from, to, diner: diner ?? undefined })
      .then(({ stats }) => {
        if (alive) setShown({ stats, from: from || stats.daily[0]?.date || to, to })
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : '加载失败')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [from, to, diner])

  function choose(next: RangeChoice) {
    lastRange = next
    setRange(next)
  }

  return (
    <div className="space-y-4 md:space-y-5">
      {switcher}

      <div>
        <h1 className="text-[21px] md:text-2xl font-bold text-stone-900 tracking-tight">饮食统计</h1>
        <p className="text-sm text-stone-500 mt-1.5 tabular-nums">
          {shown ? `${formatDay(shown.from)} – ${formatDay(shown.to)}` : '正在统计…'}
        </p>
      </div>

      {/* One filter row scopes everything below. */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap">
          {PRESETS.map((p) => (
            <Chip
              key={p.key}
              active={range.preset === p.key}
              onClick={() =>
                choose({ preset: p.key, from: p.key === 'custom' ? shown?.from || from || today : range.from, to })
              }
            >
              {p.label}
            </Chip>
          ))}
          {members.length > 1 && (
            <>
              <span className="w-px h-5 bg-stone-200 shrink-0 mx-0.5" />
              {members.map((m) => (
                <Chip key={m.id} active={diner === m.id} onClick={() => setDiner(diner === m.id ? null : m.id)}>
                  <MemberAvatar name={m.name} seed={m.id} size="xs" />
                  {m.id === meId ? '我吃的' : `${m.name}吃的`}
                </Chip>
              ))}
            </>
          )}
        </div>
        {range.preset === 'custom' && (
          <div className="flex items-center gap-2 max-w-md">
            <input
              type="date"
              aria-label="开始日期"
              value={range.from}
              max={today}
              onChange={(e) => {
                const v = e.target.value
                if (v) choose({ ...range, from: v, to: v > range.to ? v : range.to })
              }}
              className="field"
            />
            <span className="text-stone-400">–</span>
            <input
              type="date"
              aria-label="结束日期"
              value={range.to}
              max={today}
              onChange={(e) => {
                const v = e.target.value
                if (v) choose({ ...range, to: v, from: v < range.from ? v : range.from })
              }}
              className="field"
            />
          </div>
        )}
      </div>

      {error && <Callout tone="info">{error}</Callout>}

      {!shown ? (
        loading && <LoadingBlock label="正在统计饮食记录..." />
      ) : (
        <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
          {shown.stats.logs === 0 ? (
            <EmptyState
              icon={<BarChart3 className="w-6 h-6" />}
              title="这段时间没有饮食记录"
              description="换个时间范围看看，或先去记下几餐。"
            />
          ) : (
            <StatsBody
              {...shown}
              allDishes={allDishes}
              onToggleAllDishes={() => setAllDishes((v) => !v)}
              onOpenDish={setOpenDishId}
            />
          )}
        </div>
      )}

      {openDishId !== null && (
        <DishDetailSheet dishId={openDishId} onClose={() => setOpenDishId(null)} onOpenDay={onOpenDay} />
      )}
    </div>
  )
}

function StatsBody({
  stats,
  from,
  to,
  allDishes,
  onToggleAllDishes,
  onOpenDish,
}: {
  stats: MealStats
  from: string
  to: string
  allDishes: boolean
  onToggleAllDishes: () => void
  onOpenDish: (id: number) => void
}) {
  const days = diffDays(to, from) + 1
  const known = stats.homemade + stats.takeout
  const { unit, buckets } = useMemo(() => toBuckets(stats.daily, from, to), [stats, from, to])
  const servings = stats.dishes.reduce((n, d) => n + d.count, 0)
  const takeoutDishes = stats.dishes.filter(isTakeout)
  const categories = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of stats.dishes) m.set(d.category, (m.get(d.category) || 0) + d.count)
    return DISH_CATEGORIES.filter((c) => m.has(c)).map((c) => ({ name: c, count: m.get(c)! }))
  }, [stats])
  const dishes = allDishes ? stats.dishes : stats.dishes.slice(0, TOP_DISHES)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <Tile label="记录餐数" value={stats.logs} unit="餐" hint={`平均每天 ${(stats.logs / days).toFixed(1)} 餐`} />
        <Tile
          label="记录天数"
          value={stats.daily.length}
          unit={`/ ${days} 天`}
          hint={`${percent(stats.daily.length, days)} 的日子有记录`}
        />
        <Tile label="吃过的菜" value={stats.dishes.length} unit="种" hint={`共 ${servings} 次`} />
        <Tile
          label="吃外卖"
          value={stats.takeout}
          unit="餐"
          hint={known > 0 ? `占已关联菜品餐次的 ${percent(stats.takeout, known)}` : '还没有关联菜品的记录'}
        />
      </div>

      {stats.unlinked > 0 && (
        <p className="text-xs text-stone-500 leading-relaxed px-1">
          有 {stats.unlinked} 餐没有关联菜品，分不出自己做还是外卖，只计入餐数。在记录里「存为菜品 / 关联」后会自动补上。
        </p>
      )}

      <Panel title={`每${unit}餐数`}>
        <SourceTrendChart buckets={buckets} />
      </Panel>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <Panel title="最常吃的菜" aside={`${stats.dishes.length} 种`}>
            {dishes.length === 0 ? (
              <Nothing>这段时间的记录还没有关联菜品</Nothing>
            ) : (
              <>
                <ul className="-mx-2">
                  {dishes.map((d) => (
                    <DishRow key={d.dish_id} dish={d} max={stats.dishes[0].count} onOpen={() => onOpenDish(d.dish_id)} />
                  ))}
                </ul>
                {stats.dishes.length > TOP_DISHES && (
                  <button type="button" onClick={onToggleAllDishes} className="btn btn-sm btn-ghost w-full mt-1">
                    <ChevronDown className={`w-4 h-4 transition-transform ${allDishes ? 'rotate-180' : ''}`} />
                    {allDishes ? '收起' : `查看全部 ${stats.dishes.length} 种`}
                  </button>
                )}
              </>
            )}
          </Panel>

          <Panel title="餐次分布">
            <ul className="space-y-2.5">
              {stats.meals.map((m) => {
                const Icon = MEAL_META[m.meal_type].icon
                return (
                  <BarRow
                    key={m.meal_type}
                    icon={<Icon className={`w-4 h-4 ${MEAL_META[m.meal_type].text}`} />}
                    label={MEAL_LABELS[m.meal_type]}
                    value={m.count}
                    max={Math.max(...stats.meals.map((x) => x.count))}
                    unit="餐"
                    title={`${m.count} 餐，其中外卖 ${m.takeout} 餐`}
                  />
                )
              })}
            </ul>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="外卖情况" aside={`${stats.takeout} 餐`}>
            {stats.takeout === 0 ? (
              <Nothing>这段时间没有吃外卖的记录</Nothing>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="flex gap-0.5 h-3" aria-hidden>
                    {SOURCE_SERIES.filter((s) => s.key !== 'unlinked' && stats[s.key] > 0).map((s) => (
                      <span
                        key={s.key}
                        className={`${s.fill} first:rounded-l last:rounded-r`}
                        style={{ flexGrow: stats[s.key], flexBasis: 0 }}
                      />
                    ))}
                  </div>
                  <div className="flex justify-between gap-3 mt-2 text-xs text-stone-600 tabular-nums">
                    {SOURCE_SERIES.filter((s) => s.key !== 'unlinked').map((s) => (
                      <span key={s.key} className="inline-flex items-center gap-1.5">
                        <i className={`w-2.5 h-2.5 rounded-[3px] ${s.fill}`} />
                        {s.label} {stats[s.key]} 餐 · {percent(stats[s.key], known)}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="section-label mb-1">常点的店</h3>
                  <ul>
                    {stats.shops.slice(0, 5).map((s) => (
                      <li key={s.shop} className="flex items-center gap-2.5 py-1.5 text-sm">
                        <Store className="w-4 h-4 text-violet-600 shrink-0" />
                        <span className={`truncate ${s.shop ? 'text-stone-800' : 'text-stone-500'}`}>
                          {s.shop || '未填写店铺'}
                        </span>
                        <span className="ml-auto text-xs text-stone-500 shrink-0">最近 {agoLabel(s.last_date)}</span>
                        <b className="w-12 text-right font-semibold text-stone-900 tabular-nums shrink-0">{s.count} 次</b>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="section-label mb-1">常点的外卖</h3>
                  <ul>
                    {takeoutDishes.slice(0, 5).map((d) => (
                      <li key={d.dish_id}>
                        <button
                          type="button"
                          onClick={() => onOpenDish(d.dish_id)}
                          className="w-full flex items-center gap-2.5 py-1.5 text-sm text-left cursor-pointer group"
                        >
                          <ShoppingBag className="w-4 h-4 text-violet-600 shrink-0" />
                          <span className="truncate text-stone-800 group-hover:text-brand-700">{d.name}</span>
                          <span className="ml-auto text-xs text-stone-500 shrink-0">最近 {agoLabel(d.last_date)}</span>
                          <b className="w-12 text-right font-semibold text-stone-900 tabular-nums shrink-0">
                            {d.count} 次
                          </b>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Panel>

          {categories.length > 0 && (
            <Panel title="菜品分类" aside={`共 ${servings} 次`}>
              <ul className="space-y-2.5">
                {categories.map((c) => (
                  <BarRow
                    key={c.name}
                    icon={<i className={`w-2 h-2 rounded-full ${CATEGORY_DOT[c.name] || 'bg-stone-400'}`} />}
                    label={c.name}
                    value={c.count}
                    max={Math.max(...categories.map((x) => x.count))}
                    unit="次"
                    title={`${c.count} 次，占 ${percent(c.count, servings)}`}
                  />
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-8 px-3 rounded-full text-[13px] font-medium shrink-0 inline-flex items-center gap-1.5 transition cursor-pointer ${
        active
          ? 'bg-ink text-on-ink shadow-sm'
          : 'bg-surface text-stone-600 border border-stone-200/80 hover:border-stone-300 hover:text-stone-900'
      }`}
    >
      {children}
    </button>
  )
}

function Tile({ label, value, unit, hint }: { label: string; value: number; unit: string; hint: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-stone-500">{label}</div>
      <div className="mt-1 text-stone-900">
        <span className="text-[26px] font-bold leading-tight tracking-tight">{value}</span>
        <span className="ml-1 text-sm text-stone-500">{unit}</span>
      </div>
      <div className="mt-0.5 text-xs text-stone-500">{hint}</div>
    </div>
  )
}

function Panel({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="card p-4 md:p-5">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="text-[15px] font-semibold text-stone-900">{title}</h2>
        {aside && <span className="text-xs text-stone-500 tabular-nums">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function Nothing({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-stone-500">{children}</p>
}

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="block h-2" aria-hidden>
      <span className="block h-full rounded-r bg-primary" style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }} />
    </span>
  )
}

function BarRow({
  icon,
  label,
  value,
  max,
  unit,
  title,
}: {
  icon: ReactNode
  label: string
  value: number
  max: number
  unit: string
  title: string
}) {
  return (
    <li className="flex items-center gap-2.5 text-sm" title={title}>
      <span className="w-4 flex justify-center shrink-0">{icon}</span>
      <span className="w-16 text-stone-700 shrink-0">{label}</span>
      <span className="flex-1 min-w-0">
        <Bar value={value} max={max} />
      </span>
      <span className="w-12 text-right font-semibold text-stone-900 tabular-nums shrink-0">
        {value} {unit}
      </span>
    </li>
  )
}

function DishRow({ dish, max, onOpen }: { dish: DishStat; max: number; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="w-full flex items-center gap-3 px-2 py-2 rounded-xl text-left hover:bg-stone-50 transition cursor-pointer"
      >
        {dish.image_url ? (
          <img src={dish.image_url} alt="" loading="lazy" className="w-10 h-10 rounded-lg object-cover bg-stone-100 shrink-0" />
        ) : (
          <span
            className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold shrink-0 ${
              CATEGORY_TINT[dish.category] || CATEGORY_TINT['其他']
            }`}
          >
            {dish.name.slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm">
            <span className="font-medium text-stone-900 truncate">{dish.name}</span>
            {isTakeout(dish) && <ShoppingBag className="w-3.5 h-3.5 text-violet-600 shrink-0" aria-label="外卖" />}
            <span className="ml-auto text-xs text-stone-500 shrink-0">最近 {agoLabel(dish.last_date)}</span>
          </span>
          <span className="block mt-1.5">
            <Bar value={dish.count} max={max} />
          </span>
        </span>
        <b className="w-11 text-right text-sm font-semibold text-stone-900 tabular-nums shrink-0">{dish.count} 次</b>
        <ChevronRight className="w-4 h-4 text-stone-300 shrink-0 -ml-1.5" />
      </button>
    </li>
  )
}
