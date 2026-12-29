import { useEffect, useMemo, useState } from 'react'
import { ChefHat, Edit3, Plus, Search, ShoppingBag, Sparkles, Trash2, Utensils, UtensilsCrossed, X } from 'lucide-react'
import { api } from '../api/client'
import { DishDetailSheet } from '../components/DishDetailSheet'
import { DishModal } from '../components/DishModal'
import { TakeoutTag } from '../components/DishSource'
import { Callout, EmptyState, Fab, LoadingBlock, PageHeader } from '../components/ui'
import {
  DISH_CATEGORIES,
  DISH_SOURCE_LABELS,
  MEAL_LABELS,
  canEditSpace,
  formatQty,
  isTakeout,
  type Dish,
  type DishEaten,
  type DishSource,
  type IngredientOption,
  type Space,
  type UnitOption,
} from '../types'
import { CATEGORY_DOT, CATEGORY_TINT } from '../utils/category'
import { agoLabel } from '../utils/date'

interface DishesPageProps {
  currentSpace: Space | null
  onDishesChanged?: () => void
  onOpenDay: (date: string) => void
}

export function DishesPage({ currentSpace, onDishesChanged, onOpenDay }: DishesPageProps) {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [eaten, setEaten] = useState<Record<number, DishEaten>>({})
  const [viewing, setViewing] = useState<Dish | null>(null)
  const [ingredients, setIngredients] = useState<IngredientOption[]>([])
  const [units, setUnits] = useState<UnitOption[]>([])
  const [uploadEnabled, setUploadEnabled] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [showSeedConfirm, setShowSeedConfirm] = useState(false)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<'all' | DishSource>('all')
  const [category, setCategory] = useState('全部')
  const [editing, setEditing] = useState<Dish | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [notice, setNotice] = useState('')

  const writable = canEditSpace(currentSpace)
  const canShowImport = writable && !loading && dishes.length === 0

  async function load() {
    setLoading(true)
    try {
      const [dRes, iRes, uRes, upRes] = await Promise.all([
        api.listDishes(),
        api.listIngredients(),
        api.listUnits(),
        api.uploadStatus().catch(() => ({ enabled: false })),
      ])
      setDishes(dRes.dishes || [])
      setEaten(dRes.eaten || {})
      setIngredients(iRes.ingredients || [])
      setUnits(uRes.units || [])
      setUploadEnabled(Boolean(upRes.enabled))
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateUnit(name: string): Promise<UnitOption> {
    const res = await api.createUnit(name)
    const uRes = await api.listUnits()
    setUnits(uRes.units || [])
    return res.unit
  }

  useEffect(() => {
    void load()
  }, [currentSpace?.id])

  const takeoutCount = useMemo(() => dishes.filter(isTakeout).length, [dishes])
  const inSource = useMemo(
    () => (source === 'all' ? dishes : dishes.filter((d) => isTakeout(d) === (source === 'takeout'))),
    [dishes, source]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inSource.filter((d) => {
      if (category !== '全部' && d.category !== category) return false
      if (!q) return true
      if (d.name.toLowerCase().includes(q) || d.shop.toLowerCase().includes(q)) return true
      return d.ingredients.some((i) => i.name.toLowerCase().includes(q))
    })
  }, [inSource, query, category])

  async function handleSave(
    payload: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'>
  ) {
    if (editing) {
      await api.updateDish(editing.id, payload)
    } else {
      await api.createDish(payload)
    }
    await load()
    onDishesChanged?.()
  }

  async function handleDelete(dish: Dish) {
    if (!window.confirm(`确定删除菜品「${dish.name}」吗？`)) return
    await api.deleteDish(dish.id)
    await load()
    onDishesChanged?.()
  }

  async function handleConfirmSeedSamples() {
    setSeeding(true)
    setNotice('')
    try {
      const res = await api.seedSampleDishes()
      setShowSeedConfirm(false)
      await load()
      onDishesChanged?.()
      setNotice(res.added > 0 ? `已导入 ${res.added} 道经典家常菜` : '示例菜品均已在当前空间中')
      setTimeout(() => setNotice(''), 3500)
    } finally {
      setSeeding(false)
    }
  }

  const categoryCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const d of inSource) m[d.category] = (m[d.category] || 0) + 1
    return m
  }, [inSource])

  function openCreate() {
    setEditing(null)
    setShowModal(true)
  }

  return (
    <div className="space-y-5 md:space-y-6">
      <PageHeader
        title="菜品库"
        subtitle="录入常做的菜和常点的外卖，自动配菜只用自己做的"
        badge={
          dishes.length > 0 && (
            <span className="chip bg-stone-200/70 text-stone-600 tabular-nums">{dishes.length}</span>
          )
        }
        actions={
          writable && (
            <>
              {canShowImport && (
                <button
                  type="button"
                  onClick={() => setShowSeedConfirm(true)}
                  disabled={seeding}
                  className="btn btn-secondary"
                >
                  <Sparkles className="w-4 h-4 text-brand-600" />
                  {seeding ? '导入中...' : '导入示例菜'}
                </button>
              )}
              <button type="button" onClick={openCreate} className="btn btn-primary">
                <Plus className="w-4 h-4" />
                录入菜品
              </button>
            </>
          )
        }
      />

      {!writable && currentSpace && (
        <Callout tone="readonly">
          你在「{currentSpace.name}」为旁观（只读）权限，可查看全部菜品，不可新增或修改。
        </Callout>
      )}

      {notice && <Callout tone="success">{notice}</Callout>}

      {/* Search + category filter */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="搜索菜名、食材或店铺"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="field h-11 pl-10 pr-10 shadow-[var(--shadow-card)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 btn-icon w-8 h-8"
              aria-label="清空搜索"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 sm:inline-grid gap-1 p-1 rounded-2xl bg-stone-200/60">
          {(
            [
              ['all', '全部', dishes.length],
              ['homemade', DISH_SOURCE_LABELS.homemade, dishes.length - takeoutCount],
              ['takeout', DISH_SOURCE_LABELS.takeout, takeoutCount],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSource(key)}
              aria-pressed={source === key}
              className={`h-9 sm:px-6 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                source === key ? 'bg-raised text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              {key === 'homemade' && <ChefHat className="w-4 h-4" />}
              {key === 'takeout' && <ShoppingBag className="w-4 h-4" />}
              {label}
              <span className="tabular-nums text-[11px] font-medium text-stone-400">{count}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-nowrap gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap">
          {['全部', ...DISH_CATEGORIES].map((cat) => {
            const count = cat === '全部' ? inSource.length : categoryCounts[cat] || 0
            const active = category === cat
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`h-8 px-3.5 rounded-full text-[13px] font-medium shrink-0 transition cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-ink text-on-ink'
                    : 'bg-surface text-stone-600 border border-stone-200/80 hover:border-stone-300'
                }`}
              >
                {cat !== '全部' && (
                  <i className={`w-1.5 h-1.5 rounded-full ${CATEGORY_DOT[cat] || 'bg-stone-400'}`} />
                )}
                {cat}
                {count > 0 && (
                  <span className={`tabular-nums text-[11px] ${active ? 'opacity-60' : 'text-stone-400'}`}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {loading ? (
        <LoadingBlock label="正在加载菜品库..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed className="w-7 h-7" />}
          title={
            dishes.length === 0
              ? '还没有录入任何菜品'
              : source === 'takeout' && takeoutCount === 0
              ? '还没有录入外卖'
              : '没有匹配的菜品'
          }
          description={
            dishes.length === 0
              ? writable
                ? '录入你的拿手菜，或一键导入 10 道经典家常菜快速体验。'
                : '空间成员录入菜品后将在这里显示。'
              : source === 'takeout' && takeoutCount === 0
              ? '把常点的外卖存进来，记录餐饮和安排菜谱时可以直接选用。'
              : '试试清空搜索词或切换其他分类。'
          }
          action={
            dishes.length === 0 &&
            writable && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSeedConfirm(true)}
                  disabled={seeding}
                  className="btn btn-secondary"
                >
                  <Sparkles className="w-4 h-4 text-brand-600" />
                  导入示例菜
                </button>
                <button type="button" onClick={openCreate} className="btn btn-primary">
                  <Plus className="w-4 h-4" />
                  录入菜品
                </button>
              </div>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4">
          {filtered.map((dish) => {
            const ingredients = dish.ingredients.filter((i) => i.kind === 'ingredient')
            const eat = eaten[dish.id]
            const seasonings = dish.ingredients.filter((i) => i.kind === 'seasoning')
            return (
              <div key={dish.id} className="group relative card p-4 flex flex-col gap-3.5 hover:border-stone-300 transition">
                <div className="flex items-start gap-3">
                  {dish.image_url ? (
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(dish.image_url || '')}
                      className="relative z-10 w-14 h-14 rounded-xl overflow-hidden bg-stone-100 shrink-0 cursor-zoom-in"
                    >
                      <img
                        src={dish.image_url}
                        alt={dish.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <div
                      className={`w-14 h-14 rounded-xl shrink-0 flex items-center justify-center text-lg font-bold ${
                        CATEGORY_TINT[dish.category] || CATEGORY_TINT['其他']
                      }`}
                    >
                      {dish.name.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-stone-900 text-[15px] leading-snug truncate">
                      {/* Stretched over the whole card; the photo and action buttons sit above it. */}
                      <button
                        type="button"
                        onClick={() => setViewing(dish)}
                        className="max-w-full truncate text-left cursor-pointer after:absolute after:inset-0 after:rounded-2xl"
                      >
                        {dish.name}
                      </button>
                    </h3>
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {isTakeout(dish) && <TakeoutTag shop={dish.shop} />}
                      <span className="chip bg-stone-100 text-stone-600">
                        <i className={`w-1.5 h-1.5 rounded-full ${CATEGORY_DOT[dish.category] || 'bg-stone-400'}`} />
                        {dish.category}
                      </span>
                      <span className="text-[11px] text-stone-500 px-1">
                        {dish.meal_types.map((m) => MEAL_LABELS[m]).join(' · ')}
                      </span>
                    </div>
                  </div>
                  {writable && (
                    <div className="relative z-10 flex items-center -mr-1.5 -mt-1 shrink-0 md:focus-within:opacity-100 md:opacity-0 md:group-hover:opacity-100 transition">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(dish)
                          setShowModal(true)
                        }}
                        title="编辑"
                        className="btn-icon w-8 h-8"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(dish)}
                        title="删除"
                        className="btn-icon w-8 h-8 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {(ingredients.length > 0 || seasonings.length > 0) && (
                  <div className="space-y-1.5 text-[13px] leading-relaxed">
                    {ingredients.length > 0 && (
                      <div className="flex gap-2">
                        <span className="text-stone-400 shrink-0">食材</span>
                        <span className="text-stone-700">
                          {ingredients.map((i) => `${i.name} ${formatQty(i.quantity, i.unit)}`).join(' · ')}
                        </span>
                      </div>
                    )}
                    {seasonings.length > 0 && (
                      <div className="flex gap-2">
                        <span className="text-stone-400 shrink-0">调料</span>
                        <span className="text-stone-500">
                          {seasonings.map((i) => `${i.name} ${formatQty(i.quantity, i.unit)}`).join(' · ')}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {dish.notes && (
                  <p className="text-xs text-stone-500 leading-relaxed pt-3 border-t border-stone-100">
                    {dish.notes}
                  </p>
                )}

                <div className="mt-auto pt-3 border-t border-stone-100 flex items-center gap-1.5 text-xs text-stone-500 tabular-nums">
                  <Utensils className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  {eat ? (
                    <>
                      <span>
                        吃过 <b className="font-semibold text-stone-800">{eat.count}</b> 次
                      </span>
                      <span className="ml-auto">上次 {agoLabel(eat.last_date)}</span>
                    </>
                  ) : (
                    <span className="text-stone-400">还没有吃过的记录</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {writable && <Fab icon={<Plus className="w-5 h-5" />} label="录入菜品" onClick={openCreate} />}

      {/* Confirm Seed Samples Modal */}
      {showSeedConfirm && canShowImport && (
        <div
          onClick={() => !seeding && setShowSeedConfirm(false)}
          className="overlay"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-stone-900">确认导入示例家常菜？</h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    目标空间：{currentSpace?.name || '当前空间'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={() => setShowSeedConfirm(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed">
              将向当前空菜品库一次性导入 10 道常见家常菜（如西红柿炒鸡蛋、蒜蓉西兰花、红烧排骨等）及对应的食材与调料。导入后可随时编辑或删除。
            </p>
            <div className="grid grid-cols-3 sm:flex sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={seeding}
                onClick={() => setShowSeedConfirm(false)}
                className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleConfirmSeedSamples()}
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {seeding ? '正在导入...' : '确认导入 10 道示例菜'}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewing && (
        <DishDetailSheet
          dishId={viewing.id}
          initial={viewing}
          onClose={() => setViewing(null)}
          onEdit={
            writable
              ? () => {
                  setEditing(viewing)
                  setViewing(null)
                  setShowModal(true)
                }
              : undefined
          }
          onOpenDay={onOpenDay}
        />
      )}

      {showModal && writable && (
        <DishModal
          initial={editing}
          defaultSource={source === 'takeout' ? 'takeout' : 'homemade'}
          ingredients={ingredients}
          units={units}
          uploadEnabled={uploadEnabled}
          onCreateUnit={handleCreateUnit}
          onClose={() => {
            setShowModal(false)
            setEditing(null)
          }}
          onSave={handleSave}
        />
      )}

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl('')}
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl('')}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="菜品配图预览"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88dvh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  )
}
