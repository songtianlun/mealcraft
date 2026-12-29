import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Edit3, X } from 'lucide-react'
import { api } from '../api/client'
import { MEAL_LABELS, formatQty, isTakeout, type Dish, type MealLog } from '../types'
import { CATEGORY_DOT, CATEGORY_TINT } from '../utils/category'
import { addDays, agoLabel, formatDay, getTodayString, weekdayLabel } from '../utils/date'
import { MEAL_META } from '../utils/mealMeta'
import { TakeoutTag } from './DishSource'
import { PhotoLightbox } from './PhotoLightbox'
import { LoadingBlock } from './ui'

const PAGE = 20

/** A dish with its recipe and every meal it was eaten in. Omit onEdit for read-only use. */
export function DishDetailSheet({
  dishId,
  initial,
  onClose,
  onEdit,
  onOpenDay,
}: {
  dishId: number
  initial?: Dish
  onClose: () => void
  onEdit?: () => void
  onOpenDay: (date: string) => void
}) {
  const [dish, setDish] = useState<Dish | null>(initial ?? null)
  const [logs, setLogs] = useState<MealLog[] | null>(null)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [lightboxUrl, setLightboxUrl] = useState('')

  useEffect(() => {
    let alive = true
    api
      .getDish(dishId)
      .then((res) => {
        if (!alive) return
        setDish(res.dish)
        setLogs(res.logs || [])
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : '加载失败')
      })
    return () => {
      alive = false
    }
  }, [dishId])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !lightboxUrl) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, lightboxUrl])

  const today = getTodayString()
  const last = logs?.[0]?.log_date
  const monthStart = addDays(today, -29)
  const recent = logs?.filter((l) => l.log_date >= monthStart && l.log_date <= today).length ?? 0

  return (
    <>
      <div className="overlay" onClick={onClose}>
        <div
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={dish?.name || '菜品详情'}
          className="sheet sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden"
        >
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mt-3 sm:hidden shrink-0" />
          <div className="flex items-start gap-3 px-5 pt-3 sm:pt-5 pb-4 shrink-0">
            {dish &&
              (dish.image_url ? (
                <button
                  type="button"
                  onClick={() => setLightboxUrl(dish.image_url || '')}
                  aria-label="查看大图"
                  className="w-14 h-14 rounded-xl overflow-hidden bg-stone-100 shrink-0 cursor-zoom-in"
                >
                  <img src={dish.image_url} alt={dish.name} className="w-full h-full object-cover" />
                </button>
              ) : (
                <span
                  className={`w-14 h-14 rounded-xl shrink-0 flex items-center justify-center text-lg font-bold ${
                    CATEGORY_TINT[dish.category] || CATEGORY_TINT['其他']
                  }`}
                >
                  {dish.name.slice(0, 1)}
                </span>
              ))}
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold text-stone-900 leading-snug break-words">{dish?.name || '菜品详情'}</h3>
              {dish && (
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  {isTakeout(dish) && <TakeoutTag shop={dish.shop} />}
                  <span className="chip bg-stone-100 text-stone-600">
                    <i className={`w-1.5 h-1.5 rounded-full ${CATEGORY_DOT[dish.category] || 'bg-stone-400'}`} />
                    {dish.category}
                  </span>
                  <span className="text-[11px] text-stone-500 px-1">
                    {dish.meal_types.map((m) => MEAL_LABELS[m]).join(' · ')}
                  </span>
                </div>
              )}
            </div>
            <button type="button" onClick={onClose} className="btn-icon -mr-2 -mt-1 shrink-0" aria-label="关闭">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-5">
            {error ? (
              <p className="py-8 text-center text-sm text-red-600">{error}</p>
            ) : !logs ? (
              <LoadingBlock label="正在翻找吃过的记录..." />
            ) : (
              <>
                <dl className="grid grid-cols-3 rounded-2xl bg-stone-50 divide-x divide-stone-200/70 py-3 text-center">
                  <Fact label="上次吃" value={last ? agoLabel(last, today) : '—'} hint={last && formatDay(last)} />
                  <Fact label="一共吃过" value={`${logs.length} 次`} />
                  <Fact label="近 30 天" value={`${recent} 次`} />
                </dl>

                {dish && (dish.ingredients.length > 0 || dish.notes) && (
                  <div className="space-y-1.5 text-[13px] leading-relaxed">
                    {(['ingredient', 'seasoning'] as const).map((kind) => {
                      const items = dish.ingredients.filter((i) => i.kind === kind)
                      if (items.length === 0) return null
                      return (
                        <div key={kind} className="flex gap-2">
                          <span className="text-stone-400 shrink-0">{kind === 'ingredient' ? '食材' : '调料'}</span>
                          <span className="text-stone-700">
                            {items.map((i) => `${i.name} ${formatQty(i.quantity, i.unit)}`).join(' · ')}
                          </span>
                        </div>
                      )
                    })}
                    {dish.notes && (
                      <div className="flex gap-2">
                        <span className="text-stone-400 shrink-0">备注</span>
                        <span className="text-stone-700 whitespace-pre-wrap">{dish.notes}</span>
                      </div>
                    )}
                  </div>
                )}

                <section>
                  <h4 className="text-sm font-semibold text-stone-900 mb-1.5">吃过的记录</h4>
                  {logs.length === 0 ? (
                    <p className="rounded-xl bg-stone-50 px-4 py-6 text-center text-sm text-stone-500 leading-relaxed">
                      还没有吃过的记录。
                      <br />
                      记录餐饮时选上这道菜，就会出现在这里。
                    </p>
                  ) : (
                    <ul className="-mx-2">
                      {logs.slice(0, shown).map((log) => (
                        <HistoryRow
                          key={log.id}
                          log={log}
                          dishName={dish?.name}
                          today={today}
                          onOpen={() => onOpenDay(log.log_date)}
                        />
                      ))}
                    </ul>
                  )}
                  {logs.length > shown && (
                    <button
                      type="button"
                      onClick={() => setShown((n) => n + PAGE)}
                      className="btn btn-sm btn-ghost w-full mt-1"
                    >
                      <ChevronDown className="w-4 h-4" />
                      更早的 {logs.length - shown} 次
                    </button>
                  )}
                </section>
              </>
            )}
          </div>

          {onEdit && (
            <div className="px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-stone-100 shrink-0">
              <button type="button" onClick={onEdit} className="btn btn-soft w-full">
                <Edit3 className="w-4 h-4" />
                编辑菜品
              </button>
            </div>
          )}
        </div>
      </div>
      {lightboxUrl && <PhotoLightbox url={lightboxUrl} alt={dish?.name} onClose={() => setLightboxUrl('')} />}
    </>
  )
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="px-2">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-base font-bold text-stone-900">{value}</dd>
      {hint && <dd className="text-[11px] text-stone-500">{hint}</dd>}
    </div>
  )
}

function HistoryRow({
  log,
  dishName,
  today,
  onOpen,
}: {
  log: MealLog
  dishName?: string
  today: string
  onOpen: () => void
}) {
  const meta = MEAL_META[log.meal_type]
  const Icon = meta.icon
  const extra = [log.title !== dishName ? log.title : '', log.notes].filter(Boolean).join(' · ')
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title="查看这一天"
        className="w-full flex items-center gap-3 px-2 py-2 rounded-xl text-left hover:bg-stone-50 transition cursor-pointer"
      >
        {log.images[0] ? (
          <img src={log.images[0]} alt="" loading="lazy" className="w-10 h-10 rounded-lg object-cover bg-stone-100 shrink-0" />
        ) : (
          <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${meta.badge}`}>
            <Icon className="w-4 h-4" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-stone-900 tabular-nums">
            <b className="font-semibold">{formatDay(log.log_date)}</b>
            <span className="text-stone-500">
              {' '}
              {weekdayLabel(log.log_date)} · {MEAL_LABELS[log.meal_type]}
            </span>
          </span>
          {extra && <span className="block text-xs text-stone-500 truncate mt-0.5">{extra}</span>}
        </span>
        <span className="text-xs text-stone-500 tabular-nums shrink-0">{agoLabel(log.log_date, today)}</span>
        <ChevronRight className="w-4 h-4 text-stone-300 shrink-0" />
      </button>
    </li>
  )
}
