import { useEffect, useMemo, useState } from 'react'
import { Edit3, Plus, Search, Sparkles, Trash2, UtensilsCrossed } from 'lucide-react'
import { api } from '../api/client'
import { DishModal } from '../components/DishModal'
import {
  DISH_CATEGORIES,
  MEAL_LABELS,
  formatQty,
  type Dish,
  type IngredientSuggestion,
} from '../types'

interface DishesPageProps {
  onDishesChanged?: () => void
}

export function DishesPage({ onDishesChanged }: DishesPageProps) {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [suggestions, setSuggestions] = useState<IngredientSuggestion[]>([])
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('全部')
  const [editing, setEditing] = useState<Dish | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [notice, setNotice] = useState('')

  async function load() {
    setLoading(true)
    try {
      const [dRes, sRes] = await Promise.all([api.listDishes(), api.ingredientSuggestions()])
      setDishes(dRes.dishes || [])
      setSuggestions(sRes.suggestions || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return dishes.filter((d) => {
      if (category !== '全部' && d.category !== category) return false
      if (!q) return true
      if (d.name.toLowerCase().includes(q)) return true
      return d.ingredients.some((i) => i.name.toLowerCase().includes(q))
    })
  }, [dishes, query, category])

  async function handleSave(payload: Omit<Dish, 'id' | 'user_id' | 'created_at' | 'updated_at'>) {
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

  async function handleSeedSamples() {
    setSeeding(true)
    setNotice('')
    try {
      const res = await api.seedSampleDishes()
      await load()
      onDishesChanged?.()
      setNotice(res.added > 0 ? `已导入 ${res.added} 道经典家常菜` : '示例菜品均已在你的菜品库中')
      setTimeout(() => setNotice(''), 3500)
    } finally {
      setSeeding(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 tracking-tight">我的菜品库</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            预先录入平时会做的拿手菜及食材调料用量，规划菜谱时自动调用并汇总采买清单
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSeedSamples}
            disabled={seeding}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-600" />
            {seeding ? '导入中...' : '导入示例家常菜'}
          </button>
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
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="bg-white rounded-2xl border border-stone-200/80 p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="搜索菜名或食材（如：鸡蛋、番茄、排骨）..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-stone-200 bg-stone-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['全部', ...DISH_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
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
        <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-12 text-center space-y-3">
          <UtensilsCrossed className="w-10 h-10 text-stone-300 mx-auto" />
          <div className="font-medium text-stone-700">
            {dishes.length === 0 ? '还没有录入任何菜品' : '没有匹配的菜品'}
          </div>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            {dishes.length === 0
              ? '可以先点击「录入菜品」添加你的拿手菜，或「导入示例家常菜」快速体验一周菜谱规划与采买汇总。'
              : '试试清空搜索词或切换其他分类。'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((dish) => {
            const ingredients = dish.ingredients.filter((i) => i.kind === 'ingredient')
            const seasonings = dish.ingredients.filter((i) => i.kind === 'seasoning')
            return (
              <div
                key={dish.id}
                className="bg-white rounded-2xl border border-stone-200/80 p-5 flex flex-col justify-between hover:shadow-md hover:border-amber-200 transition"
              >
                <div className="space-y-3">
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
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(dish)
                          setShowModal(true)
                        }}
                        title="编辑"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(dish)}
                        title="删除"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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

      {showModal && (
        <DishModal
          initial={editing}
          suggestions={suggestions}
          onClose={() => {
            setShowModal(false)
            setEditing(null)
          }}
          onSave={handleSave}
        />
      )}
    </div>
  )
}
