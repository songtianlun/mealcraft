import { useMemo, useRef, useState } from 'react'
import { Camera, Check, ChefHat, Plus, ShoppingBag, Sparkles, Trash2, X } from 'lucide-react'
import {
  ALL_MEALS,
  COMMON_UNITS,
  DISH_CATEGORIES,
  DISH_SOURCE_LABELS,
  MEAL_LABELS,
  type Dish,
  type DishIngredient,
  type DishSource,
  type IngredientKind,
  type IngredientOption,
  type MealType,
  type UnitOption,
} from '../types'
import { compressAndUploadImage } from '../utils/imageUpload'
import { IngredientCombobox } from './IngredientCombobox'

const ADD_CUSTOM_UNIT_VALUE = '__add_custom_unit__'

interface DishModalProps {
  initial?: Dish | null
  /** Preselected source when creating. */
  defaultSource?: DishSource
  ingredients: IngredientOption[]
  units: UnitOption[]
  uploadEnabled?: boolean
  onCreateUnit: (name: string) => Promise<UnitOption>
  onClose: () => void
  onSave: (
    payload: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'>
  ) => Promise<void>
}

interface IngredientRow {
  key: number
  name: string
  kind: IngredientKind
  quantity: string
  unit: string
  note: string
  legacyUnit?: string
}

export function DishModal({
  initial,
  defaultSource = 'homemade',
  ingredients,
  units,
  uploadEnabled = false,
  onCreateUnit,
  onClose,
  onSave,
}: DishModalProps) {
  const nextRowKey = useRef(1)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const allocKey = () => nextRowKey.current++

  const catalogByLower = useMemo(() => {
    const m = new Map<string, IngredientOption>()
    for (const item of ingredients) {
      const k = item.name.trim().toLowerCase()
      if (k && !m.has(k)) m.set(k, item)
    }
    return m
  }, [ingredients])

  const [name, setName] = useState(initial?.name ?? '')
  const [source, setSource] = useState<DishSource>(initial?.source ?? defaultSource)
  const [shop, setShop] = useState(initial?.shop ?? '')
  const takeout = source === 'takeout'
  const [category, setCategory] = useState(initial?.category ?? '半荤半素')
  const [mealTypes, setMealTypes] = useState<MealType[]>(
    initial?.meal_types?.length ? initial.meal_types : ['lunch', 'dinner']
  )
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [imageUrl, setImageUrl] = useState(initial?.image_url ?? '')
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [rows, setRows] = useState<IngredientRow[]>(() => {
    if (initial?.ingredients?.length) {
      return initial.ingredients.map((i) => {
        const match = catalogByLower.get(i.name.trim().toLowerCase())
        const existingUnit = (i.unit || '').trim()
        const legacyUnit =
          match && existingUnit && existingUnit !== match.unit ? existingUnit : undefined
        return {
          key: allocKey(),
          name: match ? match.name : i.name,
          kind: match ? match.kind : i.kind,
          quantity: i.quantity ? String(i.quantity) : '',
          unit: legacyUnit ?? match?.unit ?? (existingUnit || 'g'),
          note: i.note || '',
          legacyUnit,
        }
      })
    }
    return [
      { key: allocKey(), name: '', kind: 'ingredient', quantity: '', unit: 'g', note: '' },
      { key: allocKey(), name: '', kind: 'seasoning', quantity: '', unit: '勺', note: '' },
    ]
  })
  const [focusRowKey, setFocusRowKey] = useState<number | null>(null)
  const [mergeNotice, setMergeNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Inline custom unit creation state (only used for newly created custom ingredients)
  const [addingUnitForKey, setAddingUnitForKey] = useState<number | null>(null)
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

  const usedLowerNames = useMemo(() => {
    const set = new Set<string>()
    for (const r of rows) {
      const k = r.name.trim().toLowerCase()
      if (k) set.add(k)
    }
    return set
  }, [rows])

  function flashMergeNotice(msg: string) {
    setMergeNotice(msg)
    window.setTimeout(() => {
      setMergeNotice((cur) => (cur === msg ? '' : cur))
    }, 2800)
  }

  function toggleMeal(m: MealType) {
    setMealTypes((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
    )
  }

  function updateRowByKey(rowKey: number, updater: (r: IngredientRow) => IngredientRow) {
    setRows((prev) => prev.map((r) => (r.key === rowKey ? updater(r) : r)))
  }

  function handleNameTextChange(rowKey: number, text: string) {
    const match = catalogByLower.get(text.trim().toLowerCase())
    updateRowByKey(rowKey, (r) => {
      if (match) {
        return {
          ...r,
          name: match.name,
          kind: match.kind,
          unit: match.unit,
          legacyUnit: undefined,
        }
      }
      return {
        ...r,
        name: text,
        legacyUnit: undefined,
      }
    })
  }

  function handleSelectExisting(rowKey: number, item: IngredientOption) {
    const lower = item.name.trim().toLowerCase()
    setRows((prev) => {
      const current = prev.find((r) => r.key === rowKey)
      const duplicate = prev.find(
        (r) => r.key !== rowKey && r.name.trim().toLowerCase() === lower
      )
      if (duplicate && current) {
        const curQty = parseFloat(current.quantity) || 0
        const dupQty = parseFloat(duplicate.quantity) || 0
        const combined = Math.round((dupQty + curQty) * 100) / 100
        flashMergeNotice(`「${item.name}」已在配料中，已自动合并`)
        return prev
          .filter((r) => r.key !== rowKey)
          .map((r) =>
            r.key === duplicate.key
              ? {
                  ...r,
                  name: item.name,
                  kind: item.kind,
                  unit: item.unit,
                  legacyUnit: undefined,
                  quantity: combined > 0 ? String(combined) : r.quantity,
                }
              : r
          )
      }
      return prev.map((r) =>
        r.key === rowKey
          ? {
              ...r,
              name: item.name,
              kind: item.kind,
              unit: item.unit,
              legacyUnit: undefined,
            }
          : r
      )
    })
    if (addingUnitForKey === rowKey) {
      setAddingUnitForKey(null)
      setCustomUnitName('')
    }
  }

  function handleSelectCreateNew(rowKey: number, rawName: string) {
    const trimmed = rawName.trim()
    updateRowByKey(rowKey, (r) => ({
      ...r,
      name: trimmed,
      unit: r.unit || (r.kind === 'seasoning' ? '勺' : 'g'),
      legacyUnit: undefined,
    }))
  }

  function handleUnitSelect(rowKey: number, value: string) {
    if (value === ADD_CUSTOM_UNIT_VALUE) {
      setAddingUnitForKey(rowKey)
      setCustomUnitName('')
      setError('')
      return
    }
    updateRowByKey(rowKey, (r) => ({ ...r, unit: value, legacyUnit: undefined }))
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
      if (addingUnitForKey !== null) {
        updateRowByKey(addingUnitForKey, (r) => ({
          ...r,
          unit: created.name,
          legacyUnit: undefined,
        }))
      }
      setAddingUnitForKey(null)
      setCustomUnitName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '新增单位失败')
    } finally {
      setAddingUnitBusy(false)
    }
  }

  function addRow(kind: IngredientKind) {
    const key = allocKey()
    setRows((prev) => [
      ...prev,
      { key, name: '', kind, quantity: '', unit: kind === 'seasoning' ? '勺' : 'g', note: '' },
    ])
    setFocusRowKey(key)
  }

  function removeRow(rowKey: number) {
    if (addingUnitForKey === rowKey) {
      setAddingUnitForKey(null)
      setCustomUnitName('')
    }
    setRows((prev) => prev.filter((r) => r.key !== rowKey))
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingPhoto(true)
    setError('')
    try {
      const url = await compressAndUploadImage(file, 'dishes')
      setImageUrl(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传菜品配图失败')
    } finally {
      setUploadingPhoto(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入菜品名称')
      return
    }

    // Resolve canonical values and auto-merge duplicate ingredients within the same dish.
    const merged: DishIngredient[] = []
    const mergeIdx = new Map<string, number>()

    for (const r of rows) {
      const trimmedName = r.name.trim()
      if (!trimmedName) continue
      const match = catalogByLower.get(trimmedName.toLowerCase())
      const finalName = match ? match.name : trimmedName
      const finalKind = match ? match.kind : r.kind
      const finalUnit = match ? (r.legacyUnit || match.unit) : (r.unit.trim() || '适量')
      const qty = parseFloat(r.quantity) || 0
      const note = r.note.trim()

      const mergeKey = `${finalName.toLowerCase()}\u0000${finalUnit.toLowerCase()}`
      const existingIndex = mergeIdx.get(mergeKey)
      if (existingIndex !== undefined) {
        merged[existingIndex].quantity =
          Math.round((merged[existingIndex].quantity + qty) * 100) / 100
        if (note && !merged[existingIndex].note?.includes(note)) {
          merged[existingIndex].note = merged[existingIndex].note
            ? `${merged[existingIndex].note}；${note}`
            : note
        }
      } else {
        mergeIdx.set(mergeKey, merged.length)
        merged.push({
          name: finalName,
          kind: finalKind,
          quantity: qty,
          unit: finalUnit,
          note,
        })
      }
    }

    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
        category,
        meal_types: mealTypes,
        source,
        shop: takeout ? shop.trim() : '',
        notes: notes.trim(),
        image_url: imageUrl.trim(),
        ingredients: takeout ? [] : merged,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="overlay">
      <form
        onSubmit={handleSubmit}
        className="sheet sm:max-w-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Fixed Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-4 pb-3.5 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-stone-900">
              {initial ? '编辑菜品' : takeout ? '录入外卖' : '录入拿手菜'}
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
          {/* Source: takeout has no recipe, so the ingredient section below disappears */}
          <div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-stone-100">
              {(['homemade', 'takeout'] as const).map((s) => {
                const Icon = s === 'takeout' ? ShoppingBag : ChefHat
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSource(s)}
                    aria-pressed={source === s}
                    className={`h-10 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      source !== s
                        ? 'text-stone-500 hover:text-stone-800'
                        : s === 'takeout'
                        ? 'bg-white text-violet-700 shadow-xs'
                        : 'bg-white text-brand-700 shadow-xs'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {DISH_SOURCE_LABELS[s]}
                  </button>
                )
              })}
            </div>
            {takeout && (
              <p className="text-xs text-stone-500 mt-2">
                外卖不需要食材，不会进入采买清单，也不参与自动配菜，可在菜谱里手动选用。
              </p>
            )}
            {takeout && !!initial?.ingredients.length && (
              <p className="text-xs text-red-600 mt-1">
                保存后会清除这道菜已有的 {initial.ingredients.length} 项食材与调料。
              </p>
            )}
          </div>

          {/* Dish Photo (shown when S3 attachment upload is enabled or dish already has a photo) */}
          {(uploadEnabled || imageUrl) && (
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1.5">菜品配图（可选）</label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => void handlePhotoSelected(e)}
                className="hidden"
              />
              {imageUrl ? (
                <div className="relative rounded-2xl overflow-hidden border border-stone-200 bg-stone-50">
                  <img
                    src={imageUrl}
                    alt={name || '菜品配图'}
                    className="w-full h-40 sm:h-44 object-cover"
                  />
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                    {uploadEnabled && (
                      <button
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-xl bg-stone-900/75 hover:bg-stone-900 text-white text-xs font-medium backdrop-blur-xs cursor-pointer"
                      >
                        {uploadingPhoto ? '上传中...' : '更换配图'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="px-2.5 py-1.5 rounded-xl bg-red-600/85 hover:bg-red-700 text-white text-xs font-medium backdrop-blur-xs cursor-pointer"
                    >
                      移除
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-24 rounded-2xl border border-dashed border-stone-300 hover:border-brand-400 bg-stone-50/70 hover:bg-brand-50/40 flex flex-col items-center justify-center gap-1.5 text-stone-500 hover:text-brand-700 transition cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span className="text-xs font-medium">
                    {uploadingPhoto ? '正在压缩并上传配图...' : '点击上传菜品成品图（自动压缩优化）'}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">菜品名称 *</label>
              <input
                type="text"
                required
                placeholder={takeout ? '例如：黄焖鸡米饭' : '例如：西红柿炒鸡蛋'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">分类</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-stone-300 bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              >
                {DISH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {takeout && (
            <div>
              <label htmlFor="dish-shop" className="block text-sm font-medium text-stone-700 mb-1">
                店铺（可选）
              </label>
              <input
                id="dish-shop"
                type="text"
                placeholder="例如：杨铭宇黄焖鸡"
                value={shop}
                onChange={(e) => setShop(e.target.value)}
                className="w-full h-11 sm:h-10 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              />
            </div>
          )}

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
                        ? 'bg-brand-600 text-white shadow-xs'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {MEAL_LABELS[m]}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Hidden rather than unmounted: toggling back keeps what was typed */}
          <div className={takeout ? 'hidden' : undefined}>
            <div className="flex items-center justify-between mb-1.5">
              <div>
                <label className="text-sm font-medium text-stone-700">所需食材与调料</label>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  从下拉选择已有原料自动复用单位与分类；输入新名称将自动创建
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => addRow('ingredient')}
                  className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 active:bg-emerald-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 加食材
                </button>
                <button
                  type="button"
                  onClick={() => addRow('seasoning')}
                  className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-xl bg-brand-50 text-brand-800 hover:bg-brand-100 active:bg-brand-200 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 加调料
                </button>
              </div>
            </div>

            {mergeNotice && (
              <div className="mb-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{mergeNotice}</span>
              </div>
            )}

            <div className="space-y-2">
              {rows.map((row) => {
                const trimmedName = row.name.trim()
                const matched = trimmedName
                  ? catalogByLower.get(trimmedName.toLowerCase())
                  : undefined
                const isCustomNew = trimmedName.length > 0 && !matched
                const effectiveKind: IngredientKind = matched ? matched.kind : row.kind
                const displayedUnit = matched
                  ? row.legacyUnit || matched.unit
                  : ''

                return (
                  <div
                    key={row.key}
                    className={`p-2.5 rounded-xl border space-y-2 transition ${
                      isCustomNew
                        ? 'bg-brand-50/40 border-brand-200/80'
                        : 'bg-stone-50/80 border-stone-200/70'
                    }`}
                  >
                    {/* Main row: kind badge + ingredient combobox + quantity + direct unit + delete */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <div className="flex items-center gap-2 w-full sm:flex-1 min-w-0">
                        <span
                          className={`h-10 sm:h-9 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center shrink-0 select-none ${
                            effectiveKind === 'seasoning'
                              ? 'bg-brand-100/90 text-brand-800'
                              : 'bg-emerald-100/90 text-emerald-800'
                          }`}
                        >
                          {effectiveKind === 'seasoning' ? '料' : '菜'}
                        </span>

                        <IngredientCombobox
                          value={row.name}
                          preferredKind={row.kind}
                          options={ingredients}
                          usedLowerNames={usedLowerNames}
                          autoFocus={focusRowKey === row.key}
                          placeholder={
                            row.kind === 'seasoning'
                              ? '选择或输入调料（如生抽、盐）'
                              : '选择或输入食材（如猪肉、鸡蛋）'
                          }
                          onChangeText={(text) => handleNameTextChange(row.key, text)}
                          onSelectExisting={(item) => handleSelectExisting(row.key, item)}
                          onSelectCreateNew={(newName) => handleSelectCreateNew(row.key, newName)}
                        />
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto sm:shrink-0">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="用量"
                          value={row.quantity}
                          onChange={(e) =>
                            updateRowByKey(row.key, (r) => ({ ...r, quantity: e.target.value }))
                          }
                          className="flex-1 sm:w-20 sm:flex-none h-10 sm:h-9 px-2.5 text-sm rounded-lg border border-stone-300 bg-white focus:outline-none focus:border-brand-500"
                        />

                        {/* Existing ingredient: directly display canonical unit without a dropdown */}
                        {matched ? (
                          <span
                            title="已绑定原料默认单位"
                            className="h-10 sm:h-9 min-w-[3.25rem] px-2.5 rounded-lg bg-white border border-stone-200 text-sm font-medium text-stone-700 inline-flex items-center justify-center shrink-0"
                          >
                            {displayedUnit}
                          </span>
                        ) : !isCustomNew ? (
                          <span className="h-10 sm:h-9 min-w-[3.25rem] px-2.5 rounded-lg bg-stone-100/80 text-xs text-stone-400 inline-flex items-center justify-center shrink-0">
                            单位
                          </span>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => removeRow(row.key)}
                          title="移除"
                          className="h-10 sm:h-9 w-9 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Legacy unit mismatch helper (only when editing old dishes with inconsistent unit) */}
                    {matched && row.legacyUnit && row.legacyUnit !== matched.unit && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-200/70 text-[11px] text-stone-500">
                        <span>
                          原料库中「{matched.name}」的统一单位为 <b>{matched.unit}</b>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateRowByKey(row.key, (r) => ({
                              ...r,
                              unit: matched.unit,
                              legacyUnit: undefined,
                            }))
                          }
                          className="text-brand-700 font-medium hover:underline shrink-0 cursor-pointer"
                        >
                          统一为 {matched.unit}
                        </button>
                      </div>
                    )}

                    {/* Custom new ingredient controls: only choose kind & unit when creating a brand new ingredient */}
                    {isCustomNew && (
                      <div className="pt-2 border-t border-brand-200/70 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-brand-100 text-brand-800">
                            <Sparkles className="w-3 h-3" />
                            新原料·保存时自动创建
                          </span>

                          <div className="flex items-center gap-2 ml-auto w-full sm:w-auto">
                            <select
                              value={row.kind}
                              aria-label="选择新原料分类"
                              onChange={(e) => {
                                const nextKind = e.target.value as IngredientKind
                                updateRowByKey(row.key, (r) => ({
                                  ...r,
                                  kind: nextKind,
                                }))
                              }}
                              className="flex-1 sm:flex-none h-9 px-2.5 text-xs rounded-lg border border-brand-300 bg-white focus:outline-none focus:border-brand-500"
                            >
                              <option value="ingredient">食材</option>
                              <option value="seasoning">调料</option>
                            </select>

                            <select
                              value={row.unit || '适量'}
                              aria-label="选择新原料单位"
                              onChange={(e) => handleUnitSelect(row.key, e.target.value)}
                              className="flex-1 sm:w-28 sm:flex-none h-9 px-2.5 text-xs rounded-lg border border-brand-300 bg-white focus:outline-none focus:border-brand-500"
                            >
                              {unitNames.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                              <option value={ADD_CUSTOM_UNIT_VALUE}>+ 新增单位...</option>
                            </select>
                          </div>
                        </div>

                        {addingUnitForKey === row.key && (
                          <div className="flex items-center gap-2 pt-1.5 border-t border-brand-200/60">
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
                                  setAddingUnitForKey(null)
                                }
                              }}
                              className="flex-1 h-9 px-3 text-sm rounded-lg border border-brand-400 bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15"
                            />
                            <button
                              type="button"
                              disabled={addingUnitBusy}
                              onClick={() => void handleConfirmAddUnit()}
                              className="h-9 px-3 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {addingUnitBusy ? '保存中' : '添加'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAddingUnitForKey(null)
                                setCustomUnitName('')
                              }}
                              className="h-9 px-2.5 rounded-lg bg-stone-200/80 text-stone-600 text-xs font-medium hover:bg-stone-300/80 shrink-0 cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {rows.length === 0 && (
                <p className="text-xs text-stone-400 text-center py-3">
                  点击上方按钮添加食材或调料，方便规划后自动汇总采买量
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{takeout ? '口味 / 备注（可选）' : '做法要点 / 备注（可选）'}</label>
            <textarea
              rows={2}
              placeholder={takeout ? '比如：微辣、少油、不要香菜...' : '记录火候、配菜小贴士...'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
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
            className="col-span-2 h-11 sm:h-10 px-6 rounded-xl text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 shadow-xs cursor-pointer"
          >
            {saving ? '保存中...' : '保存菜品'}
          </button>
        </div>
      </form>
    </div>
  )
}
