import { useMemo, useState } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import {
  ALL_MEALS,
  COMMON_UNITS,
  DISH_CATEGORIES,
  MEAL_LABELS,
  type Dish,
  type DishIngredient,
  type IngredientKind,
  type IngredientSuggestion,
  type MealType,
  type UnitOption,
} from '../types'

const ADD_CUSTOM_UNIT_VALUE = '__add_custom_unit__'

interface DishModalProps {
  initial?: Dish | null
  suggestions: IngredientSuggestion[]
  units: UnitOption[]
  onCreateUnit: (name: string) => Promise<UnitOption>
  onClose: () => void
  onSave: (
    payload: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'>
  ) => Promise<void>
}

interface IngredientRow {
  name: string
  kind: IngredientKind
  quantity: string
  unit: string
  note: string
}

export function DishModal({
  initial,
  suggestions,
  units,
  onCreateUnit,
  onClose,
  onSave,
}: DishModalProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [category, setCategory] = useState(initial?.category ?? '半荤半素')
  const [mealTypes, setMealTypes] = useState<MealType[]>(
    initial?.meal_types?.length ? initial.meal_types : ['lunch', 'dinner']
  )
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [rows, setRows] = useState<IngredientRow[]>(() => {
    if (initial?.ingredients?.length) {
      return initial.ingredients.map((i) => ({
        name: i.name,
        kind: i.kind,
        quantity: i.quantity ? String(i.quantity) : '',
        unit: i.unit || 'g',
        note: i.note || '',
      }))
    }
    return [
      { name: '', kind: 'ingredient', quantity: '', unit: 'g', note: '' },
      { name: '', kind: 'seasoning', quantity: '', unit: '勺', note: '' },
    ]
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Inline custom unit creation state
  const [addingUnitForRow, setAddingUnitForRow] = useState<number | null>(null)
  const [customUnitName, setCustomUnitName] = useState('')
  const [addingUnitBusy, setAddingUnitBusy] = useState(false)

  const unitNames = useMemo(() => {
    const base = units.length > 0 ? units.map((u) => u.name) : COMMON_UNITS
    const set = new Set<string>(base)
    for (const r of rows) {
      if (r.unit.trim()) set.add(r.unit.trim())
    }
    return Array.from(set)
  }, [units, rows])

  function toggleMeal(m: MealType) {
    setMealTypes((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
    )
  }

  function updateRow(idx: number, patch: Partial<IngredientRow>) {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const next = { ...r, ...patch }
        if (patch.name !== undefined) {
          const match = suggestions.find((s) => s.name === patch.name)
          if (match) {
            next.kind = match.kind
            if (!r.quantity && match.unit) next.unit = match.unit
          }
        }
        return next
      })
    )
  }

  function handleUnitSelect(idx: number, value: string) {
    if (value === ADD_CUSTOM_UNIT_VALUE) {
      setAddingUnitForRow(idx)
      setCustomUnitName('')
      setError('')
      return
    }
    updateRow(idx, { unit: value })
  }

  async function handleConfirmAddUnit() {
    const trimmed = customUnitName.trim()
    if (!trimmed) {
      setError('请输入新单位名称')
      return
    }
    setAddingUnitBusy(true)
    setError('')
    try {
      const created = await onCreateUnit(trimmed)
      if (addingUnitForRow !== null) {
        updateRow(addingUnitForRow, { unit: created.name })
      }
      setAddingUnitForRow(null)
      setCustomUnitName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '新增单位失败')
    } finally {
      setAddingUnitBusy(false)
    }
  }

  function addRow(kind: IngredientKind) {
    setRows((prev) => [
      ...prev,
      { name: '', kind, quantity: '', unit: kind === 'seasoning' ? '勺' : 'g', note: '' },
    ])
  }

  function removeRow(idx: number) {
    if (addingUnitForRow === idx) {
      setAddingUnitForRow(null)
      setCustomUnitName('')
    }
    setRows((prev) => prev.filter((_, i) => i !== idx))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入菜品名称')
      return
    }
    const ingredients: DishIngredient[] = rows
      .filter((r) => r.name.trim() !== '')
      .map((r) => ({
        name: r.name.trim(),
        kind: r.kind,
        quantity: parseFloat(r.quantity) || 0,
        unit: r.unit.trim() || '适量',
        note: r.note.trim(),
      }))

    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
        category,
        meal_types: mealTypes,
        notes: notes.trim(),
        ingredients,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Fixed Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-4 pb-3.5 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-stone-900">
              {initial ? '编辑菜品' : '录入拿手菜'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">菜品名称 *</label>
              <input
                type="text"
                required
                placeholder="例如：西红柿炒鸡蛋"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">分类</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-stone-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              >
                {DISH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-2">适用餐次</label>
            <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-2">
              {ALL_MEALS.map((m) => {
                const selected = mealTypes.includes(m)
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMeal(m)}
                    className={`h-10 sm:h-auto sm:px-3.5 sm:py-1.5 rounded-xl sm:rounded-full text-sm font-medium transition cursor-pointer ${
                      selected
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {MEAL_LABELS[m]}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-stone-700">所需食材与调料</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => addRow('ingredient')}
                  className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 active:bg-emerald-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 加食材
                </button>
                <button
                  type="button"
                  onClick={() => addRow('seasoning')}
                  className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 active:bg-amber-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 加调料
                </button>
              </div>
            </div>

            <datalist id="ingredient-suggestions">
              {suggestions.map((s) => (
                <option key={`${s.kind}:${s.name}`} value={s.name} />
              ))}
            </datalist>

            <div className="space-y-2.5">
              {rows.map((row, idx) => (
                <div
                  key={idx}
                  className="bg-stone-50/80 p-2.5 rounded-xl border border-stone-200/70 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={row.kind}
                      onChange={(e) => updateRow(idx, { kind: e.target.value as IngredientKind })}
                      className="col-span-4 sm:col-span-2 h-10 sm:h-9 px-2 text-xs rounded-lg border border-stone-300 bg-white"
                    >
                      <option value="ingredient">食材</option>
                      <option value="seasoning">调料</option>
                    </select>
                    <input
                      type="text"
                      list="ingredient-suggestions"
                      placeholder="名称（如番茄、生抽）"
                      value={row.name}
                      onChange={(e) => updateRow(idx, { name: e.target.value })}
                      className="col-span-8 sm:col-span-4 h-10 sm:h-9 px-2.5 text-sm rounded-lg border border-stone-300 bg-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="用量"
                      value={row.quantity}
                      onChange={(e) => updateRow(idx, { quantity: e.target.value })}
                      className="col-span-5 sm:col-span-2 h-10 sm:h-9 px-2.5 text-sm rounded-lg border border-stone-300 bg-white focus:outline-none focus:border-amber-500"
                    />
                    <select
                      value={row.unit || '适量'}
                      onChange={(e) => handleUnitSelect(idx, e.target.value)}
                      aria-label="选择单位"
                      className="col-span-5 sm:col-span-3 h-10 sm:h-9 px-2.5 text-sm rounded-lg border border-stone-300 bg-white focus:outline-none focus:border-amber-500"
                    >
                      {unitNames.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                      <option value={ADD_CUSTOM_UNIT_VALUE}>+ 新增单位...</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      title="移除"
                      className="col-span-2 sm:col-span-1 h-10 sm:h-9 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Inline custom unit creator for this row */}
                  {addingUnitForRow === idx && (
                    <div className="flex items-center gap-2 pt-1.5 border-t border-stone-200/70">
                      <input
                        type="text"
                        autoFocus
                        maxLength={20}
                        placeholder="输入新单位（如：颗、袋、两、小碗）"
                        value={customUnitName}
                        onChange={(e) => setCustomUnitName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleConfirmAddUnit()
                          } else if (e.key === 'Escape') {
                            setAddingUnitForRow(null)
                          }
                        }}
                        className="flex-1 h-9 px-3 text-sm rounded-lg border border-amber-400 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                      <button
                        type="button"
                        disabled={addingUnitBusy}
                        onClick={() => void handleConfirmAddUnit()}
                        className="h-9 px-3 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {addingUnitBusy ? '保存中' : '添加'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingUnitForRow(null)
                          setCustomUnitName('')
                        }}
                        className="h-9 px-2.5 rounded-lg bg-stone-200/80 text-stone-600 text-xs font-medium hover:bg-stone-300/80 shrink-0 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {rows.length === 0 && (
                <p className="text-xs text-stone-400 text-center py-3">
                  点击上方按钮添加食材或调料，方便规划后自动汇总采买量
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">做法要点 / 备注（可选）</label>
            <textarea
              rows={2}
              placeholder="记录火候、配菜小贴士..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        {/* Fixed Bottom Footer */}
        <div className="px-5 sm:px-6 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-4 border-t border-stone-100 bg-white shrink-0 grid grid-cols-3 sm:flex sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="col-span-2 h-11 sm:h-10 px-6 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 shadow-xs cursor-pointer"
          >
            {saving ? '保存中...' : '保存菜品'}
          </button>
        </div>
      </form>
    </div>
  )
}
