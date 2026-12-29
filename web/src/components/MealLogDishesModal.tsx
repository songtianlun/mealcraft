import { useEffect, useMemo, useRef, useState } from 'react'
import { BookmarkPlus, Check, ChefHat, ImageOff, Library, Link2, Plus, Search, ShoppingBag, X } from 'lucide-react'
import { api } from '../api/client'
import {
  DISH_CATEGORIES,
  DISH_SOURCE_LABELS,
  MEAL_LABELS,
  isTakeout,
  type Dish,
  type DishSource,
  type MealLog,
} from '../types'
import { formatMonthDayWeek } from '../utils/date'
import { exactDish, logDishNames, notesWithLeftovers, similarDishes } from '../utils/logDishes'
import { TakeoutTag } from './DishSource'
import { LoadingBlock } from './ui'

interface Draft {
  key: number
  /** Set when this item links a library dish; the fields below are then unused. */
  linked: Dish | null
  name: string
  source: DishSource
  shop: string
  category: string
  notes: string
  image: string
}

/** Turns a meal log's content into library dishes and/or links it to dishes already there. */
export function MealLogDishesModal({
  log,
  onClose,
  onSaved,
}: {
  log: MealLog
  onClose: () => void
  /** Receives the updated log and the whole up-to-date dish library. */
  onSaved: (log: MealLog, dishes: Dish[], createdCount: number) => void
}) {
  const nextKey = useRef(1)
  const [library, setLibrary] = useState<Dish[] | null>(null)
  const [items, setItems] = useState<Draft[]>([])
  const [picking, setPicking] = useState(false)
  // null = follow the automatic text until someone edits it.
  const [editedNotes, setEditedNotes] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function makeDraft(patch: Partial<Draft>): Draft {
    return {
      key: nextKey.current++,
      linked: null,
      name: '',
      source: 'homemade',
      shop: '',
      category: log.meal_type === 'breakfast' ? '早餐' : '半荤半素',
      notes: '',
      image: log.images[0] || '',
      ...patch,
    }
  }

  // Always start from a fresh library: a stale one would miss dishes and drop existing links.
  useEffect(() => {
    let alive = true
    api
      .listDishes()
      .then(({ dishes }) => {
        if (!alive) return
        const byId = new Map(dishes.map((d) => [d.id, d]))
        const linked = log.dish_ids.flatMap((id) => byId.get(id) ?? [])
        const names = logDishNames(log).filter((n) => !linked.some((d) => n.includes(d.name)))
        const matches = names.map((n) => exactDish(n, dishes))
        const newCount = matches.filter((m) => !m).length
        let photo = 0
        const drafts = [
          ...linked.map((d) => makeDraft({ linked: d })),
          ...names.map((name, i) =>
            matches[i]
              ? makeDraft({ linked: matches[i] })
              : makeDraft({
                  name,
                  image: log.images[photo++] || log.images[0] || '',
                  // With several dishes there's no telling which one the note is about.
                  notes: newCount === 1 ? log.notes : '',
                })
          ),
        ]
        setItems(drafts.length > 0 ? drafts : [makeDraft({ notes: log.notes })])
        setLibrary(dishes)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : '菜品库加载失败')
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log.id])

  const names = items.map((i) => (i.linked ? i.linked.name : i.name.trim())).filter(Boolean)
  const uniqueNames = Array.from(new Set(names))
  const title = uniqueNames.join('、') || log.title
  const notes = editedNotes ?? (uniqueNames.length > 0 ? notesWithLeftovers(log, uniqueNames) : log.notes)
  const linkedIds = new Set(items.flatMap((i) => (i.linked ? [i.linked.id] : [])))
  const newCount = items.filter((i) => !i.linked).length
  const canSave = library !== null && !saving && (items.length > 0 || log.dish_ids.length > 0)

  function patch(key: number, p: Partial<Draft>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i)))
  }

  function remove(key: number) {
    setItems((prev) => prev.filter((i) => i.key !== key))
  }

  /** Replace a new item with a library dish (dropping it when that dish is already listed). */
  function linkItem(key: number, dish: Dish) {
    if (linkedIds.has(dish.id)) remove(key)
    else patch(key, { linked: dish })
  }

  function togglePick(dish: Dish) {
    setItems((prev) => {
      if (prev.some((i) => i.linked?.id === dish.id)) return prev.filter((i) => i.linked?.id !== dish.id)
      // The untouched blank item is only a starting point, not something to save.
      return [...prev.filter((i) => i.linked || i.name.trim()), makeDraft({ linked: dish })]
    })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSave || !library) return
    if (items.some((i) => !i.linked && !i.name.trim())) {
      setError('请给每个新菜品起个名字，或移除不需要的')
      return
    }
    setError('')
    setSaving(true)
    try {
      const res = await api.setMealLogDishes(log.id, {
        title,
        notes: notes.trim(),
        items: items.map((i) =>
          i.linked
            ? { dish_id: i.linked.id }
            : {
                dish: {
                  name: i.name.trim(),
                  category: i.category,
                  meal_types:
                    log.meal_type === 'lunch' || log.meal_type === 'dinner' ? ['lunch', 'dinner'] : [log.meal_type],
                  source: i.source,
                  shop: i.source === 'takeout' ? i.shop.trim() : '',
                  notes: i.notes.trim(),
                  image_url: i.image,
                  ingredients: [],
                },
              }
        ),
      })
      onSaved(res.log, [...res.dishes, ...library], res.dishes.length)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="整理成菜品"
        className="sheet sm:max-w-xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0">
                <BookmarkPlus className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-stone-900">整理成菜品</h2>
                <p className="text-[11px] text-stone-500 truncate">
                  {formatMonthDayWeek(log.log_date)} · {MEAL_LABELS[log.meal_type]}
                  {log.title && ` · ${log.title}`}
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} className="btn-icon shrink-0" aria-label="关闭">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {!library ? (
            !error && <LoadingBlock label="正在比对菜品库..." />
          ) : (
            <>
              {items.map((item) =>
                item.linked ? (
                  <LinkedCard key={item.key} dish={item.linked} onRemove={() => remove(item.key)} />
                ) : (
                  <NewDishCard
                    key={item.key}
                    item={item}
                    photos={log.images}
                    logNotes={log.notes}
                    suggestions={similarDishes(item.name, library)}
                    onPatch={(p) => patch(item.key, p)}
                    onLink={(d) => linkItem(item.key, d)}
                    onRemove={() => remove(item.key)}
                  />
                )
              )}
              {items.length === 0 && (
                <p className="py-4 text-center text-sm text-stone-400">
                  {log.dish_ids.length > 0 ? '保存后，这条记录将不再关联任何菜品' : '添加一个菜品开始吧'}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, makeDraft({})])}
                  className="btn btn-secondary"
                >
                  <Plus className="w-4 h-4" />
                  新建菜品
                </button>
                <button
                  type="button"
                  onClick={() => setPicking((v) => !v)}
                  aria-expanded={picking}
                  disabled={library.length === 0}
                  className={`btn ${picking ? 'btn-soft' : 'btn-secondary'}`}
                >
                  <Library className="w-4 h-4" />
                  从菜品库选
                </button>
              </div>

              {picking && <LibraryPicker dishes={library} picked={linkedIds} onToggle={togglePick} />}

              <div className="pt-2">
                <label htmlFor="log-dishes-notes" className="block text-sm font-semibold text-stone-800 mb-1.5">
                  这一餐的备注
                  <span className="ml-1.5 text-xs font-normal text-stone-400">只留在这条记录里</span>
                </label>
                <textarea
                  id="log-dishes-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setEditedNotes(e.target.value)}
                  placeholder="比如：这次偏咸、换了家分店"
                  className="field block h-auto py-2"
                />
                <p className="text-xs text-stone-500 mt-1.5 break-words">
                  保存后记录标题为「{title || '（无标题）'}」，原来填写的其他内容会放进备注。
                </p>
              </div>
            </>
          )}
        </div>

        {error && (
          <div className="mx-5 my-3 shrink-0 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="px-5 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-3.5 border-t border-stone-100 bg-surface shrink-0 grid grid-cols-3 sm:flex sm:justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            取消
          </button>
          <button type="submit" disabled={!canSave} className="btn btn-primary col-span-2 disabled:opacity-50">
            {saving ? '保存中...' : newCount > 0 ? `存入 ${newCount} 个菜品并关联` : '保存关联'}
          </button>
        </div>
      </form>
    </div>
  )
}

function DishThumb({ dish, className }: { dish: Dish; className: string }) {
  return (
    <span className={`rounded-xl overflow-hidden bg-stone-100 text-stone-400 flex items-center justify-center shrink-0 ${className}`}>
      {dish.image_url ? (
        <img src={dish.image_url} alt="" loading="lazy" className="w-full h-full object-cover" />
      ) : isTakeout(dish) ? (
        <ShoppingBag className="w-4 h-4" />
      ) : (
        <ChefHat className="w-4 h-4" />
      )}
    </span>
  )
}

function LinkedCard({ dish, onRemove }: { dish: Dish; onRemove: () => void }) {
  return (
    <div className="rounded-2xl border border-brand-200/80 bg-brand-50/50 p-3 flex items-center gap-3">
      <DishThumb dish={dish} className="w-12 h-12" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-[15px] text-stone-900 truncate">{dish.name}</span>
          {isTakeout(dish) && <TakeoutTag shop={dish.shop} />}
        </div>
        <div className="mt-0.5 text-xs text-brand-700 inline-flex items-center gap-1">
          <Link2 className="w-3 h-3" />
          关联菜品库已有菜品
        </div>
      </div>
      <button type="button" onClick={onRemove} className="btn-icon w-8 h-8 shrink-0" aria-label={`取消关联${dish.name}`}>
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}

function NewDishCard({
  item,
  photos,
  logNotes,
  suggestions,
  onPatch,
  onLink,
  onRemove,
}: {
  item: Draft
  photos: string[]
  logNotes: string
  suggestions: Dish[]
  onPatch: (p: Partial<Draft>) => void
  onLink: (d: Dish) => void
  onRemove: () => void
}) {
  const takeout = item.source === 'takeout'
  return (
    <div className="rounded-2xl border border-stone-200/80 p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={item.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          placeholder="菜品名称"
          aria-label="菜品名称"
          className="field font-semibold flex-1 min-w-0"
        />
        <button type="button" onClick={onRemove} className="btn-icon w-8 h-8 shrink-0" aria-label="移除这个菜品">
          <X className="w-4 h-4" />
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
          菜品库已有，直接关联：
          {suggestions.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => onLink(d)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-brand-50 text-brand-800 font-medium hover:bg-brand-100 transition cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
              {d.name}
              {isTakeout(d) && <span className="text-violet-700">{d.shop || '外卖'}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100">
          {(['homemade', 'takeout'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onPatch({ source: s })}
              aria-pressed={item.source === s}
              className={`h-8 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                item.source !== s
                  ? 'text-stone-500 hover:text-stone-800'
                  : `bg-raised shadow-xs ${s === 'takeout' ? 'text-violet-700' : 'text-brand-700'}`
              }`}
            >
              {DISH_SOURCE_LABELS[s]}
            </button>
          ))}
        </div>
        <select
          value={item.category}
          onChange={(e) => onPatch({ category: e.target.value })}
          aria-label="分类"
          className="field"
        >
          {DISH_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {takeout && (
        <input
          type="text"
          value={item.shop}
          onChange={(e) => onPatch({ shop: e.target.value })}
          placeholder="店铺（可选）"
          aria-label="店铺"
          className="field"
        />
      )}

      {photos.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar p-0.5" role="group" aria-label="菜品图片">
          {photos.map((url, i) => (
            <button
              key={url}
              type="button"
              onClick={() => onPatch({ image: url })}
              aria-pressed={item.image === url}
              aria-label={`用第 ${i + 1} 张照片作为菜品图片`}
              className={`relative w-14 h-14 rounded-xl overflow-hidden bg-stone-100 shrink-0 cursor-pointer transition ${
                item.image === url ? 'ring-2 ring-brand-500' : 'opacity-60 hover:opacity-100'
              }`}
            >
              <img src={url} alt="" className="w-full h-full object-cover" />
              {item.image === url && (
                <span className="absolute right-0.5 bottom-0.5 w-4 h-4 rounded-full bg-primary text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPatch({ image: '' })}
            aria-pressed={!item.image}
            className={`w-14 h-14 rounded-xl bg-stone-100 text-stone-500 text-[11px] shrink-0 flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              item.image ? '' : 'ring-2 ring-brand-500'
            }`}
          >
            <ImageOff className="w-4 h-4" />
            不用图
          </button>
        </div>
      )}

      <div>
        <textarea
          rows={item.notes ? 2 : 1}
          value={item.notes}
          onChange={(e) => onPatch({ notes: e.target.value })}
          placeholder={takeout ? '菜品说明（可选）' : '做法或说明（可选），食材可稍后在菜品库补充'}
          aria-label="菜品说明"
          className="field block h-auto py-2"
        />
        {logNotes && !item.notes && (
          <button
            type="button"
            onClick={() => onPatch({ notes: logNotes })}
            className="mt-1 text-xs font-medium text-brand-700 hover:underline cursor-pointer"
          >
            填入记录的备注
          </button>
        )}
      </div>
    </div>
  )
}

function LibraryPicker({
  dishes,
  picked,
  onToggle,
}: {
  dishes: Dish[]
  picked: Set<number>
  onToggle: (d: Dish) => void
}) {
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return dishes.filter((d) => !q || [d.name, d.category, d.shop].some((t) => t.toLowerCase().includes(q)))
  }, [dishes, query])
  return (
    <div className="rounded-2xl border border-stone-200/80 overflow-hidden">
      <div className="relative border-b border-stone-100">
        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          placeholder="搜索菜名、分类或店铺"
          aria-label="搜索菜品库"
          className="w-full h-10 pl-9 pr-3 text-sm bg-transparent focus:outline-none"
        />
      </div>
      <div className="max-h-56 overflow-y-auto p-1.5">
        {shown.map((d) => {
          const on = picked.has(d.id)
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => onToggle(d)}
              aria-pressed={on}
              className={`w-full flex items-center gap-2.5 p-1.5 rounded-xl text-left transition cursor-pointer ${
                on ? 'bg-brand-50' : 'hover:bg-stone-50'
              }`}
            >
              <DishThumb dish={d} className="w-9 h-9" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-stone-800 truncate">{d.name}</span>
                <span className="block text-xs text-stone-400 truncate">
                  {d.category}
                  {isTakeout(d) && ` · 外卖${d.shop ? ` · ${d.shop}` : ''}`}
                </span>
              </span>
              {on && <Check className="w-4 h-4 text-brand-600 shrink-0 mr-1" />}
            </button>
          )
        })}
        {shown.length === 0 && <p className="py-6 text-center text-sm text-stone-400">没有找到匹配的菜品</p>}
      </div>
    </div>
  )
}
