import { useEffect, useMemo, useState } from 'react'
import { Edit3, Eye, Plus, Search, Sparkles, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { api } from '../api/client'
import { DishModal } from '../components/DishModal'
import {
  DISH_CATEGORIES,
  MEAL_LABELS,
  canEditSpace,
  formatQty,
  type Dish,
  type IngredientOption,
  type Space,
  type UnitOption,
} from '../types'

interface DishesPageProps {
  currentSpace: Space | null
  onDishesChanged?: () => void
}

export function DishesPage({ currentSpace, onDishesChanged }: DishesPageProps) {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [ingredients, setIngredients] = useState<IngredientOption[]>([])
  const [units, setUnits] = useState<UnitOption[]>([])
  const [uploadEnabled, setUploadEnabled] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [showSeedConfirm, setShowSeedConfirm] = useState(false)
  const [query, setQuery] = useState('')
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return dishes.filter((d) => {
      if (category !== '全部' && d.category !== category) return false
      if (!q) return true
      if (d.name.toLowerCase().includes(q)) return true
      return d.ingredients.some((i) => i.name.toLowerCase().includes(q))
    })
  }, [dishes, query, category])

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

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-stone-900 tracking-tight">
            {currentSpace ? `${currentSpace.name} · 菜品库` : '菜品库'}
          </h1>
          <p className="text-xs md:text-sm text-stone-500 mt-0.5">
            预先录入平时会做的拿手菜及食材调料用量，规划菜谱时自动调用并汇总采买清单
          </p>
        </div>

        {/* Desktop actions */}
        {writable && (
          <div className="hidden md:flex items-center gap-2 shrink-0">
            {canShowImport && (
              <button
                type="button"
                onClick={() => setShowSeedConfirm(true)}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                {seeding ? '导入中...' : '导入示例家常菜'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditing(null)
                setShowModal(true)
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              录入菜品
            </button>
          </div>
        )}
      </div>

      {!writable && currentSpace && (
        <div className="px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs sm:text-sm text-sky-800 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-sky-600" />
          <span>你在「{currentSpace.name}」为旁观（只读）权限，可查看全部菜品，不可新增或修改。</span>
        </div>
      )}

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Search & Horizontal-scroll Category Filter on mobile */}
      <div className="bg-white rounded-2xl border border-stone-200/80 p-3.5 md:p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="搜索菜名或食材（如：鸡蛋、番茄、排骨）..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 md:py-2 rounded-xl border border-stone-200 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 text-sm"
          />
        </div>
        <div className="flex flex-nowrap md:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {['全部', ...DISH_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-1.5 md:py-1 rounded-full text-xs font-medium shrink-0 transition cursor-pointer ${
                category === cat
                  ? 'bg-stone-900 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-16 text-stone-400 text-sm">正在加载菜品库...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-10 md:p-12 text-center space-y-3">
          <UtensilsCrossed className="w-10 h-10 text-stone-300 mx-auto" />
          <div className="font-medium text-stone-700">
            {dishes.length === 0 ? '当前空间还没有录入任何菜品' : '没有匹配的菜品'}
          </div>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            {dishes.length === 0
              ? writable
                ? '点击下方「录入菜品」添加拿手菜，或「导入示例菜」快速体验一周菜谱规划与采买汇总。'
                : '空间创建者或参与成员录入菜品后将在这里显示。'
              : '试试清空搜索词或切换其他分类。'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 md:gap-4">
          {filtered.map((dish) => {
            const ingredients = dish.ingredients.filter((i) => i.kind === 'ingredient')
            const seasonings = dish.ingredients.filter((i) => i.kind === 'seasoning')
            return (
              <div
                key={dish.id}
                className="bg-white rounded-2xl border border-stone-200/80 overflow-hidden flex flex-col justify-between hover:shadow-md hover:border-amber-200 transition"
              >
                {dish.image_url && (
                  <button
                    type="button"
                    onClick={() => setLightboxUrl(dish.image_url || '')}
                    className="block w-full h-40 overflow-hidden bg-stone-100 cursor-zoom-in"
                  >
                    <img
                      src={dish.image_url}
                      alt={dish.name}
                      loading="lazy"
                      className="w-full h-full object-cover hover:scale-[1.03] transition duration-300"
                    />
                  </button>
                )}
                <div className="p-4 md:p-5 space-y-3 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-stone-900 text-base">{dish.name}</h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-100 text-stone-700">
                          {dish.category}
                        </span>
                        {dish.meal_types.map((m) => (
                          <span
                            key={m}
                            className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-800"
                          >
                            {MEAL_LABELS[m]}
                          </span>
                        ))}
                      </div>
                    </div>
                    {writable && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(dish)
                            setShowModal(true)
                          }}
                          title="编辑"
                          className="p-2 md:p-1.5 rounded-xl md:rounded-lg text-stone-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(dish)}
                          title="删除"
                          className="p-2 md:p-1.5 rounded-xl md:rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {ingredients.length > 0 && (
                    <div>
                      <div className="text-[11px] font-medium text-stone-400 mb-1">食材</div>
                      <div className="flex flex-wrap gap-1.5">
                        {ingredients.map((i, idx) => (
                          <span
                            key={idx}
                            className="text-xs px-2 py-0.5 rounded-lg bg-emerald-50/80 text-emerald-900 border border-emerald-100"
                          >
                            {i.name} {formatQty(i.quantity, i.unit)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {seasonings.length > 0 && (
                    <div>
                      <div className="text-[11px] font-medium text-stone-400 mb-1">调料</div>
                      <div className="flex flex-wrap gap-1.5">
                        {seasonings.map((i, idx) => (
                          <span
                            key={idx}
                            className="text-xs px-2 py-0.5 rounded-lg bg-stone-100/90 text-stone-700"
                          >
                            {i.name} {formatQty(i.quantity, i.unit)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {dish.notes && (
                    <p className="text-xs text-stone-500 leading-relaxed pt-1 border-t border-stone-100">
                      {dish.notes}
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Mobile Sticky Bottom Action Bar (above TabBar) */}
      {writable && (
        <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 bg-white/95 backdrop-blur-md border-t border-stone-200/90 px-3 py-2 shadow-[0_-4px_14px_rgba(0,0,0,0.05)]">
          <div className="max-w-lg mx-auto flex items-center gap-2">
            {canShowImport && (
              <button
                type="button"
                onClick={() => setShowSeedConfirm(true)}
                disabled={seeding}
                className="h-11 px-3.5 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                {seeding ? '导入中...' : '导入示例菜'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditing(null)
                setShowModal(true)
              }}
              className="flex-1 h-11 px-4 rounded-xl text-sm font-semibold bg-amber-600 text-white active:bg-amber-700 shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              录入菜品
            </button>
          </div>
        </div>
      )}

      {/* Confirm Seed Samples Modal */}
      {showSeedConfirm && canShowImport && (
        <div
          onClick={() => !seeding && setShowSeedConfirm(false)}
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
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
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {seeding ? '正在导入...' : '确认导入 10 道示例菜'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && writable && (
        <DishModal
          initial={editing}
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
          className="fixed inset-0 z-[70] bg-stone-950/85 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out"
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
