import { useEffect } from 'react'
import { BookmarkPlus, CalendarDays, Clock, Edit3, Trash2, X } from 'lucide-react'
import { MEAL_LABELS, isTakeout, type Dish, type MealLog } from '../types'
import { formatMonthDayWeek, relativeDayLabel } from '../utils/date'
import { MEAL_META } from '../utils/mealMeta'
import type { DinerMember } from '../utils/diners'
import { DinerTag, LogAttribution } from './MemberAvatar'

export function MealLogDetailSheet({
  log,
  dishById,
  members,
  writable,
  onClose,
  onEdit,
  onOrganize,
  onDelete,
  onOpenDay,
  onOpenPhoto,
}: {
  log: MealLog
  dishById: Map<number, Dish>
  members: DinerMember[]
  writable: boolean
  onClose: () => void
  onEdit: () => void
  onOrganize: () => void
  onDelete: () => void
  onOpenDay: () => void
  onOpenPhoto: (url: string) => void
}) {
  const meta = MEAL_META[log.meal_type]
  const Icon = meta.icon
  const rel = relativeDayLabel(log.log_date)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="overlay" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={log.title || MEAL_LABELS[log.meal_type]}
        className="sheet sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden"
      >
        <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mt-3 sm:hidden shrink-0" />
        <div className="flex items-start justify-between gap-3 px-5 pt-3 sm:pt-5 pb-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${meta.badge}`}>
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs text-stone-500 tabular-nums">
                {rel ? `${rel} · ` : ''}
                {formatMonthDayWeek(log.log_date)} · {MEAL_LABELS[log.meal_type]}
              </div>
              <h3 className="text-lg font-bold text-stone-900 leading-snug mt-0.5 break-words">
                {log.title || `${MEAL_LABELS[log.meal_type]}（照片记录）`}
              </h3>
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn-icon -mr-2 -mt-1 shrink-0" aria-label="关闭">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-4">
          {log.eaten_at && (
            <div className="inline-flex items-center gap-1.5 text-sm text-stone-500 tabular-nums">
              <Clock className="w-4 h-4 text-stone-400" />
              {log.eaten_at} 用餐
            </div>
          )}

          {log.dish_ids.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {log.dish_ids.map((id) => {
                const d = dishById.get(id)
                if (!d) return null
                return (
                  <span key={id} className={`chip text-xs px-2.5 py-1 rounded-lg ${meta.tint} ${meta.text}`}>
                    {d.name}
                    {isTakeout(d) && <span className="text-violet-700">外卖{d.shop && ` · ${d.shop}`}</span>}
                  </span>
                )
              })}
            </div>
          )}

          {writable && (
            <button type="button" onClick={onOrganize} className="btn btn-sm btn-soft">
              <BookmarkPlus className="w-4 h-4" />
              {log.dish_ids.some((id) => dishById.has(id)) ? '调整菜品' : '存为菜品 / 关联'}
            </button>
          )}

          {log.notes && (
            <p className="text-[15px] text-stone-700 leading-relaxed whitespace-pre-wrap bg-stone-50 rounded-xl px-3.5 py-3">
              {log.notes}
            </p>
          )}

          {log.images.length > 0 && (
            <div className={`grid gap-1.5 ${log.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {log.images.map((url) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => onOpenPhoto(url)}
                  className={`overflow-hidden rounded-xl bg-stone-100 cursor-zoom-in ${
                    log.images.length === 1 ? 'aspect-[4/3]' : 'aspect-square'
                  }`}
                >
                  <img src={url} alt={log.title} loading="lazy" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-stone-200/80 px-3.5 py-3 space-y-2.5">
            {members.length > 1 && (log.diners || []).length > 0 && (
              <div className="pb-2.5 border-b border-stone-100">
                <DinerTag log={log} members={members} variant="detailed" />
              </div>
            )}
            <LogAttribution log={log} variant="detailed" />
          </div>
        </div>

        <div className="px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-stone-100 flex items-center gap-2 shrink-0">
          <button type="button" onClick={onOpenDay} className="btn btn-secondary flex-1">
            <CalendarDays className="w-4 h-4" />
            查看当天
          </button>
          {writable && (
            <>
              <button type="button" onClick={onEdit} className="btn btn-soft flex-1">
                <Edit3 className="w-4 h-4" />
                编辑
              </button>
              <button
                type="button"
                onClick={onDelete}
                aria-label="删除"
                title="删除"
                className="btn-icon w-10 h-10 text-stone-400 hover:text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
