import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Image as ImageIcon, Plus, Search, Users, UtensilsCrossed, X } from 'lucide-react'
import { api } from '../api/client'
import { MealLogDetailSheet } from '../components/MealLogDetailSheet'
import { MealLogDishesModal } from '../components/MealLogDishesModal'
import { MealLogModal } from '../components/MealLogModal'
import { DinerTag, LogAttribution, MemberAvatar } from '../components/MemberAvatar'
import { PhotoLightbox } from '../components/PhotoLightbox'
import { Callout, EmptyState, Fab, LoadingBlock } from '../components/ui'
import {
  ALL_MEALS,
  MEAL_LABELS,
  canEditSpace,
  type Dish,
  type MealLog,
  type MealLogInput,
  type MealType,
  type Space,
} from '../types'
import {
  addMonths,
  endOfMonth,
  getTodayString,
  parseYMD,
  relativeDayLabel,
  startOfMonth,
  weekdayLabel,
} from '../utils/date'
import { isFamilyMeal, logIncludesDiner, type DinerMember } from '../utils/diners'
import { MEAL_META, defaultMealByHour } from '../utils/mealMeta'

const MEAL_ORDER: Record<MealType, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 }

function sortDayLogs(a: MealLog, b: MealLog) {
  return (
    MEAL_ORDER[a.meal_type] - MEAL_ORDER[b.meal_type] ||
    (a.eaten_at || '').localeCompare(b.eaten_at || '') ||
    a.id - b.id
  )
}

interface DayGroup {
  date: string
  logs: MealLog[]
}

interface MonthGroup {
  month: string // YYYY-MM-01
  days: DayGroup[]
  total: number
}

export function MealHistoryView({
  currentSpace,
  dishes,
  onDishesChange,
  uploadEnabled,
  members: spaceMembers,
  meId,
  switcher,
  onOpenDay,
}: {
  currentSpace: Space | null
  dishes: Dish[]
  onDishesChange: (dishes: Dish[]) => void
  uploadEnabled: boolean
  members: DinerMember[]
  meId: number
  switcher: ReactNode
  onOpenDay: (date: string) => void
}) {
  const today = getTodayString()
  const writable = canEditSpace(currentSpace)

  const [logs, setLogs] = useState<MealLog[]>([])
  const [oldestMonth, setOldestMonth] = useState<string | null>(null)
  const [earliest, setEarliest] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [initialDone, setInitialDone] = useState(false)
  const [error, setError] = useState('')

  const [query, setQuery] = useState('')
  const [mealFilter, setMealFilter] = useState<MealType | 'all'>('all')
  const [memberFilter, setMemberFilter] = useState<number | 'all' | 'family'>('all')
  const [photosOnly, setPhotosOnly] = useState(false)

  const [detail, setDetail] = useState<MealLog | null>(null)
  const [editing, setEditing] = useState<{ log: MealLog | null; date: string; meal: MealType } | null>(null)
  const [organizing, setOrganizing] = useState<MealLog | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState('')
  const [notice, setNotice] = useState('')

  const loadingRef = useRef(false)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const dishById = useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes])

  const loadMonth = useCallback(async (month: string, first: boolean) => {
    if (loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError('')
    try {
      const res = await api.listMealLogs({ from: month, to: endOfMonth(month), with_earliest: first })
      setLogs((prev) => {
        const seen = new Set(prev.map((l) => l.id))
        return [...prev, ...(res.logs || []).filter((l) => !seen.has(l.id))]
      })
      setOldestMonth(month)
      if (first) setEarliest(res.earliest || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      loadingRef.current = false
      setLoading(false)
      setInitialDone(true)
    }
  }, [])

  useEffect(() => {
    void loadMonth(startOfMonth(today), true)
  }, [loadMonth, today])

  const nextMonth = oldestMonth ? addMonths(oldestMonth, -1) : null
  const hasMore = Boolean(nextMonth && earliest && endOfMonth(nextMonth) >= earliest)

  // Infinite scroll: whenever the sentinel is near the viewport, pull the previous month.
  // Re-created after every load so empty months are skipped until the screen is filled.
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || error) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && nextMonth) void loadMonth(nextMonth, false)
      },
      { rootMargin: '600px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, nextMonth, loadMonth, error, logs.length])

  // "Who ate" filter options: the space's members, or (if unavailable) whoever appears in the logs.
  const members = useMemo(() => {
    if (spaceMembers.length > 0) return spaceMembers
    const map = new Map<number, string>()
    for (const l of logs) {
      if (!map.has(l.user_id)) map.set(l.user_id, l.author_name || '家人')
    }
    return Array.from(map, ([id, name]) => ({ id, name }))
  }, [logs, spaceMembers])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return logs.filter((l) => {
      if (mealFilter !== 'all' && l.meal_type !== mealFilter) return false
      if (memberFilter === 'family' && !isFamilyMeal(l.diner_ids || [], spaceMembers)) return false
      if (typeof memberFilter === 'number' && !logIncludesDiner(l, memberFilter)) return false
      if (photosOnly && l.images.length === 0) return false
      if (q) {
        const hay = [l.title, l.notes, l.author_name, l.updater_name, ...(l.diners || []).map((d) => d.name), ...l.dish_ids.map((id) => dishById.get(id)?.name)]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [logs, query, mealFilter, memberFilter, photosOnly, dishById, spaceMembers])

  const months: MonthGroup[] = useMemo(() => {
    const byDate = new Map<string, MealLog[]>()
    for (const l of filtered) {
      const arr = byDate.get(l.log_date)
      if (arr) arr.push(l)
      else byDate.set(l.log_date, [l])
    }
    const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a))
    const out: MonthGroup[] = []
    for (const date of dates) {
      const month = startOfMonth(date)
      let g = out[out.length - 1]
      if (!g || g.month !== month) {
        g = { month, days: [], total: 0 }
        out.push(g)
      }
      const dayLogs = byDate.get(date)!.sort(sortDayLogs)
      g.days.push({ date, logs: dayLogs })
      g.total += dayLogs.length
    }
    return out
  }, [filtered])

  const stats = useMemo(() => {
    const days = new Set(filtered.map((l) => l.log_date)).size
    const photos = filtered.reduce((a, l) => a + l.images.length, 0)
    const freq = new Map<number, number>()
    for (const l of filtered) for (const id of l.dish_ids) freq.set(id, (freq.get(id) || 0) + 1)
    const top = Array.from(freq)
      .filter(([id]) => dishById.has(id))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id, n]) => ({ name: dishById.get(id)!.name, n }))
    return { count: filtered.length, days, photos, top }
  }, [filtered, dishById])

  const filtersActive = query.trim() !== '' || mealFilter !== 'all' || memberFilter !== 'all' || photosOnly
  const visibleMeals = mealFilter === 'all' ? ALL_MEALS : [mealFilter]

  function flashNotice(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(''), 2600)
  }

  async function handleSave(payload: MealLogInput) {
    if (editing?.log) {
      const res = await api.updateMealLog(editing.log.id, payload)
      setLogs((prev) => prev.map((l) => (l.id === res.log.id ? res.log : l)))
      setDetail((d) => (d && d.id === res.log.id ? res.log : d))
      flashNotice('餐饮记录已更新')
    } else {
      const res = await api.createMealLog(payload)
      setLogs((prev) => [res.log, ...prev])
      flashNotice('已记下一餐！')
    }
  }

  async function handleDelete(log: MealLog) {
    if (!window.confirm(`确定删除这条${MEAL_LABELS[log.meal_type]}记录「${log.title}」吗？`)) return
    await api.deleteMealLog(log.id)
    setLogs((prev) => prev.filter((l) => l.id !== log.id))
    setDetail(null)
    flashNotice('已删除记录')
  }

  function openAdd(date: string, meal: MealType) {
    setEditing({ log: null, date, meal })
  }

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex items-center justify-between gap-3">
        {switcher}
        {writable && (
          <button
            type="button"
            onClick={() => openAdd(today, defaultMealByHour())}
            className="btn btn-primary hidden md:inline-flex"
          >
            <Plus className="w-4 h-4" />
            记录一餐
          </button>
        )}
      </div>

      <div>
        <h1 className="text-[21px] md:text-2xl font-bold text-stone-900 tracking-tight">一起吃过的每一餐</h1>
        <p className="text-sm text-stone-500 mt-1.5 tabular-nums">
          {initialDone ? (
            <>
              {filtersActive ? '筛选出 ' : '已载入 '}
              <b className="text-stone-700 font-semibold">{stats.count}</b> 条记录 · {stats.days} 天
              {stats.photos > 0 && ` · ${stats.photos} 张照片`}
              {stats.top.length > 0 && (
                <span className="hidden sm:inline">
                  {' · 最常吃 '}
                  {stats.top.map((t, i) => (
                    <span key={t.name}>
                      {i > 0 && '、'}
                      <span className="text-brand-700">{t.name}</span>
                      <span className="text-stone-400">×{t.n}</span>
                    </span>
                  ))}
                </span>
              )}
            </>
          ) : (
            '正在翻阅饮食日记…'
          )}
        </p>
      </div>

      {/* Toolbar */}
      <div className="card p-2.5 space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索菜名、备注或家人…"
            className="field pl-9 pr-9 bg-stone-50/80 border-transparent focus:bg-surface"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清除搜索"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 btn-icon w-7 h-7"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-2.5 px-2.5" data-no-swipe>
          <FilterChip active={mealFilter === 'all'} onClick={() => setMealFilter('all')}>
            全部餐次
          </FilterChip>
          {ALL_MEALS.map((m) => {
            const meta = MEAL_META[m]
            const Icon = meta.icon
            return (
              <FilterChip key={m} active={mealFilter === m} onClick={() => setMealFilter(mealFilter === m ? 'all' : m)}>
                <Icon className={`w-3.5 h-3.5 ${mealFilter === m ? '' : meta.text}`} />
                {MEAL_LABELS[m]}
              </FilterChip>
            )
          })}
          <span className="w-px h-5 bg-stone-200 shrink-0 mx-0.5" />
          <FilterChip active={photosOnly} onClick={() => setPhotosOnly((v) => !v)}>
            <ImageIcon className="w-3.5 h-3.5" />
            有照片
          </FilterChip>
          {members.length > 1 && (
            <>
              <span className="w-px h-5 bg-stone-200 shrink-0 mx-0.5" />
              {spaceMembers.length > 1 && (
                <FilterChip
                  active={memberFilter === 'family'}
                  onClick={() => setMemberFilter(memberFilter === 'family' ? 'all' : 'family')}
                >
                  <Users className="w-3.5 h-3.5" />
                  全家餐
                </FilterChip>
              )}
              {members.map((m) => (
                <FilterChip
                  key={m.id}
                  active={memberFilter === m.id}
                  onClick={() => setMemberFilter(memberFilter === m.id ? 'all' : m.id)}
                >
                  <MemberAvatar name={m.name} seed={m.id} size="xs" />
                  {m.id === meId ? '我吃的' : `${m.name}吃的`}
                </FilterChip>
              ))}
            </>
          )}
        </div>
      </div>

      {notice && <Callout tone="success">{notice}</Callout>}
      {error && (
        <Callout
          tone="info"
          action={
            nextMonth && (
              <button type="button" className="btn btn-sm btn-soft" onClick={() => void loadMonth(nextMonth, false)}>
                重试
              </button>
            )
          }
        >
          {error}
        </Callout>
      )}

      {!initialDone ? (
        <LoadingBlock label="正在加载全部记录..." />
      ) : logs.length === 0 && !hasMore ? (
        <EmptyState
          icon={<UtensilsCrossed className="w-6 h-6" />}
          title="还没有饮食记录"
          description="从今天的早餐开始，记下家里的每一餐吧。照片、备注和谁做的饭都会留在这里。"
          action={
            writable && (
              <button type="button" className="btn btn-primary" onClick={() => openAdd(today, defaultMealByHour())}>
                <Plus className="w-4 h-4" />
                记录第一餐
              </button>
            )
          }
        />
      ) : (
        <div className="space-y-6">
          {months.length === 0 && !loading && (
            <div className="card py-10 text-center text-sm text-stone-400">
              {filtersActive ? '已载入的记录中没有符合条件的' : '这段时间没有记录'}
              {hasMore && '，继续向下滚动可加载更早的记录'}
            </div>
          )}

          {months.map((mg) => {
            const md = parseYMD(mg.month)
            return (
              <section key={mg.month} className="animate-[fade-in_0.3s_ease-out]">
                <div className="flex items-baseline justify-between gap-2 px-1 mb-2.5">
                  <h2 className="text-[15px] font-bold text-stone-800 tabular-nums">
                    {md.getFullYear() !== parseYMD(today).getFullYear() && `${md.getFullYear()}年`}
                    {md.getMonth() + 1}月
                  </h2>
                  <span className="text-xs text-stone-400 tabular-nums">
                    {mg.days.length} 天 · {mg.total} 条
                  </span>
                </div>

                {/* Desktop / tablet: date × meal matrix */}
                <div className="hidden md:block card overflow-clip">
                  <div
                    className="grid sticky top-14 lg:top-0 z-10 bg-stone-50/95 backdrop-blur border-b border-stone-200/70 text-xs font-semibold text-stone-500"
                    style={{ gridTemplateColumns: `96px repeat(${visibleMeals.length}, minmax(0, 1fr))` }}
                  >
                    <div className="px-4 py-2.5">日期</div>
                    {visibleMeals.map((m) => {
                      const Icon = MEAL_META[m].icon
                      return (
                        <div key={m} className="px-3 py-2.5 inline-flex items-center gap-1.5 border-l border-stone-200/70">
                          <Icon className={`w-3.5 h-3.5 ${MEAL_META[m].text}`} />
                          {MEAL_LABELS[m]}
                        </div>
                      )
                    })}
                  </div>
                  <div className="divide-y divide-stone-100">
                    {mg.days.map((day) => (
                      <div
                        key={day.date}
                        className="grid group/row hover:bg-brand-50/20 transition-colors"
                        style={{ gridTemplateColumns: `96px repeat(${visibleMeals.length}, minmax(0, 1fr))` }}
                      >
                        <DateCell date={day.date} today={today} onOpen={() => onOpenDay(day.date)} />
                        {visibleMeals.map((m) => {
                          const cellLogs = day.logs.filter((l) => l.meal_type === m)
                          return (
                            <div key={m} className="border-l border-stone-100 p-1.5 min-w-0 flex flex-col gap-1">
                              {cellLogs.map((l) => (
                                <MatrixEntry
                                  key={l.id}
                                  log={l}
                                  wide={visibleMeals.length === 1}
                                  dishById={dishById}
                                  members={spaceMembers}
                                  onOpen={() => setDetail(l)}
                                />
                              ))}
                              {cellLogs.length === 0 &&
                                (writable ? (
                                  <button
                                    type="button"
                                    onClick={() => openAdd(day.date, m)}
                                    className="flex-1 min-h-10 rounded-lg text-xs text-transparent group-hover/row:text-stone-300 hover:!text-brand-600 hover:bg-brand-50 inline-flex items-center justify-center gap-1 transition cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    补记
                                  </button>
                                ) : (
                                  <span className="flex-1 min-h-10 flex items-center justify-center text-stone-200">—</span>
                                ))}
                            </div>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mobile: compact day-grouped list */}
                <div className="md:hidden space-y-3">
                  {mg.days.map((day) => (
                    <MobileDay
                      key={day.date}
                      day={day}
                      today={today}
                      dishById={dishById}
                      members={spaceMembers}
                      onOpenDay={() => onOpenDay(day.date)}
                      onOpen={(l) => setDetail(l)}
                    />
                  ))}
                </div>
              </section>
            )
          })}

          <div ref={sentinelRef} className="h-px" />
          <div className="flex justify-center py-2">
            {loading ? (
              <span className="inline-flex items-center gap-2 text-sm text-stone-400">
                <span className="w-4 h-4 rounded-full border-2 border-stone-200 border-t-brand-500 animate-spin" />
                正在加载更早的记录…
              </span>
            ) : hasMore && nextMonth ? (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void loadMonth(nextMonth, false)}>
                <ChevronDown className="w-4 h-4" />
                加载 {parseYMD(nextMonth).getMonth() + 1} 月的记录
              </button>
            ) : (
              logs.length > 0 && (
                <span className="text-xs text-stone-400">
                  {earliest ? `从 ${earliest.replace(/-/g, '.')} 开始记录，已经全部展示啦` : '已经到底啦'}
                </span>
              )
            )}
          </div>
        </div>
      )}

      {writable && (
        <Fab icon={<Plus className="w-5 h-5" />} label="记录一餐" onClick={() => openAdd(today, defaultMealByHour())} />
      )}

      {detail && (
        <MealLogDetailSheet
          log={detail}
          dishById={dishById}
          members={spaceMembers}
          writable={writable}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setEditing({ log: detail, date: detail.log_date, meal: detail.meal_type })
            setDetail(null)
          }}
          onOrganize={() => {
            setOrganizing(detail)
            setDetail(null)
          }}
          onDelete={() => void handleDelete(detail)}
          onOpenDay={() => onOpenDay(detail.log_date)}
          onOpenPhoto={setLightboxUrl}
        />
      )}

      {editing && writable && (
        <MealLogModal
          initial={editing.log}
          defaultDate={editing.date}
          defaultMealType={editing.meal}
          dishes={dishes}
          uploadEnabled={uploadEnabled}
          members={spaceMembers}
          meId={meId}
          spaceId={currentSpace?.id ?? 0}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}

      {organizing && writable && (
        <MealLogDishesModal
          log={organizing}
          onClose={() => setOrganizing(null)}
          onSaved={(log, library, created) => {
            onDishesChange(library)
            setLogs((prev) => prev.map((l) => (l.id === log.id ? log : l)))
            flashNotice(created > 0 ? `已存入 ${created} 个菜品并关联` : '已更新关联的菜品')
          }}
        />
      )}

      {lightboxUrl && <PhotoLightbox url={lightboxUrl} onClose={() => setLightboxUrl('')} />}
    </div>
  )
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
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

function DateCell({ date, today, onOpen }: { date: string; today: string; onOpen: () => void }) {
  const d = parseYMD(date)
  const rel = relativeDayLabel(date, today)
  const isToday = date === today
  return (
    <button
      type="button"
      onClick={onOpen}
      title="查看这一天"
      className="px-4 py-2.5 text-left flex flex-col justify-center cursor-pointer hover:bg-brand-50/60 transition"
    >
      <span className={`text-xl font-bold leading-none tabular-nums ${isToday ? 'text-brand-600' : 'text-stone-800'}`}>
        {d.getDate()}
      </span>
      <span className={`text-[11px] mt-1 ${isToday ? 'text-brand-600 font-semibold' : 'text-stone-400'}`}>
        {rel || weekdayLabel(date)}
        {rel && <span className="text-stone-400 font-normal"> · {weekdayLabel(date)}</span>}
      </span>
    </button>
  )
}

function MatrixEntry({
  log,
  wide,
  dishById,
  members,
  onOpen,
}: {
  log: MealLog
  wide: boolean
  dishById: Map<number, Dish>
  members: DinerMember[]
  onOpen: () => void
}) {
  const thumb = log.images[0]
  const dishNames = log.dish_ids.map((id) => dishById.get(id)?.name).filter(Boolean)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left rounded-lg px-2 py-1.5 flex gap-2 hover:bg-surface hover:shadow-[var(--shadow-card)] hover:ring-1 hover:ring-stone-200/80 transition cursor-pointer"
    >
      {thumb && (
        <span className="relative w-9 h-9 rounded-md overflow-hidden bg-stone-100 shrink-0">
          <img src={thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
          {log.images.length > 1 && (
            <span className="absolute bottom-0 right-0 px-1 text-[9px] leading-[14px] font-semibold text-white bg-black/60 rounded-tl">
              {log.images.length}
            </span>
          )}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block text-[13px] text-stone-800 font-medium leading-snug ${wide ? 'line-clamp-1' : 'line-clamp-2'}`}>
          {log.title || (thumb ? '照片记录' : '（无标题）')}
        </span>
        {wide && (log.notes || dishNames.length > 0) && (
          <span className="block text-xs text-stone-500 truncate mt-0.5">{log.notes || dishNames.join('、')}</span>
        )}
        <span className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-400 tabular-nums">
          <LogAttribution log={log} variant="compact" />
          {log.eaten_at && <span>{log.eaten_at}</span>}
          <DinerTag log={log} members={members} variant="compact" />
          {!thumb && log.notes && !wide && <span className="truncate">· {log.notes}</span>}
        </span>
      </span>
    </button>
  )
}

function MobileDay({
  day,
  today,
  dishById,
  members,
  onOpenDay,
  onOpen,
}: {
  day: DayGroup
  today: string
  dishById: Map<number, Dish>
  members: DinerMember[]
  onOpenDay: () => void
  onOpen: (l: MealLog) => void
}) {
  const d = parseYMD(day.date)
  const rel = relativeDayLabel(day.date, today)
  const isToday = day.date === today
  const recorded = new Set(day.logs.map((l) => l.meal_type))
  return (
    <div className="card overflow-clip">
      <button
        type="button"
        onClick={onOpenDay}
        className="w-full flex items-center gap-2.5 px-3.5 pt-3 pb-2 text-left cursor-pointer"
      >
        <span
          className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 tabular-nums ${
            isToday ? 'bg-primary text-white' : 'bg-stone-100 text-stone-800'
          }`}
        >
          <span className="text-[15px] font-bold leading-none">{d.getDate()}</span>
          <span className={`text-[9px] mt-0.5 leading-none ${isToday ? 'text-white/80' : 'text-stone-400'}`}>
            {weekdayLabel(day.date)}
          </span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-stone-800">
            {rel || `${d.getMonth() + 1}月${d.getDate()}日`}
          </span>
          <span className="flex items-center gap-1 mt-1">
            {ALL_MEALS.map((m) => (
              <span
                key={m}
                className={`h-1 w-3.5 rounded-full ${recorded.has(m) ? MEAL_META[m].dot : 'bg-stone-200'}`}
              />
            ))}
            <span className="text-[11px] text-stone-400 ml-1">{day.logs.length} 条</span>
          </span>
        </span>
        <span className="text-[11px] text-stone-400 shrink-0">查看 ›</span>
      </button>
      <div className="px-1.5 pb-1.5">
        {day.logs.map((l) => (
          <MobileEntry key={l.id} log={l} dishById={dishById} members={members} onOpen={() => onOpen(l)} />
        ))}
      </div>
    </div>
  )
}

function MobileEntry({
  log,
  dishById,
  members,
  onOpen,
}: {
  log: MealLog
  dishById: Map<number, Dish>
  members: DinerMember[]
  onOpen: () => void
}) {
  const meta = MEAL_META[log.meal_type]
  const Icon = meta.icon
  const thumb = log.images[0]
  const sub = log.notes || log.dish_ids.map((id) => dishById.get(id)?.name).filter(Boolean).join('、')
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left active:bg-stone-100 transition cursor-pointer"
    >
      <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.badge}`}>
        <Icon className="w-4 h-4" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-stone-800 truncate">
          {log.title || (thumb ? '照片记录' : MEAL_LABELS[log.meal_type])}
        </span>
        <span className="flex items-center gap-1.5 mt-0.5 text-[11px] text-stone-400 min-w-0">
          <span className={`${meta.text} shrink-0`}>{MEAL_LABELS[log.meal_type]}</span>
          {log.eaten_at && <span className="tabular-nums shrink-0">{log.eaten_at}</span>}
          <span className="shrink-0 max-w-[6rem] flex">
            <DinerTag log={log} members={members} variant="compact" />
          </span>
          {sub && <span className="truncate">· {sub}</span>}
        </span>
      </span>
      {thumb ? (
        <span className="relative w-10 h-10 rounded-lg overflow-hidden bg-stone-100 shrink-0">
          <img src={thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
          {log.images.length > 1 && (
            <span className="absolute bottom-0 right-0 px-1 text-[9px] leading-[14px] font-semibold text-white bg-black/60 rounded-tl">
              {log.images.length}
            </span>
          )}
        </span>
      ) : null}
      <LogAttribution log={log} variant="compact" />
    </button>
  )
}
