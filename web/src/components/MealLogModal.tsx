import { useMemo, useRef, useState } from 'react'
import { Camera, Check, Clock, Plus, Sparkles, Utensils, X } from 'lucide-react'
import { ALL_MEALS, MEAL_LABELS, type Dish, type MealLog, type MealType } from '../types'
import { compressAndUploadImage } from '../utils/imageUpload'

interface MealLogModalProps {
  initial?: MealLog | null
  defaultDate: string
  defaultMealType: MealType
  dishes: Dish[]
  plannedDishesForSlot?: { dishId: number; name: string }[]
  uploadEnabled: boolean
  onClose: () => void
  onSave: (
    payload: Omit<MealLog, 'id' | 'space_id' | 'user_id' | 'author_name' | 'created_at' | 'updated_at'>
  ) => Promise<void>
}

function currentHHMM(): string {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

export function MealLogModal({
  initial,
  defaultDate,
  defaultMealType,
  dishes,
  plannedDishesForSlot = [],
  uploadEnabled,
  onClose,
  onSave,
}: MealLogModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [logDate, setLogDate] = useState(initial?.log_date || defaultDate)
  const [mealType, setMealType] = useState<MealType>(initial?.meal_type || defaultMealType)
  const [eatenAt, setEatenAt] = useState(initial?.eaten_at || currentHHMM())
  const [title, setTitle] = useState(initial?.title || '')
  const [dishIds, setDishIds] = useState<number[]>(initial?.dish_ids || [])
  const [notes, setNotes] = useState(initial?.notes || '')
  const [images, setImages] = useState<string[]>(initial?.images || [])
  const [dishSearch, setDishSearch] = useState('')
  const [uploadingCount, setUploadingCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase()
    const list = q
      ? dishes.filter((d) => d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q))
      : dishes
    return list.slice(0, 24)
  }, [dishes, dishSearch])

  function togglePickDish(dish: Dish) {
    const exists = dishIds.includes(dish.id)
    if (exists) {
      setDishIds((prev) => prev.filter((id) => id !== dish.id))
      return
    }
    setDishIds((prev) => [...prev, dish.id])
    setTitle((prev) => {
      const clean = prev.trim()
      if (!clean) return dish.name
      if (clean.includes(dish.name)) return clean
      return `${clean}、${dish.name}`
    })
  }

  function applyPlannedDishes() {
    if (plannedDishesForSlot.length === 0) return
    const names = plannedDishesForSlot.map((d) => d.name)
    const ids = plannedDishesForSlot.map((d) => d.dishId).filter((id) => id > 0)
    setTitle(names.join('、'))
    setDishIds(Array.from(new Set(ids)))
  }

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    const remaining = Math.max(0, 6 - images.length)
    if (remaining === 0) {
      setError('单条餐饮记录最多附带 6 张照片')
      return
    }
    const batch = files.slice(0, remaining)
    setError('')
    setUploadingCount((c) => c + batch.length)
    try {
      const uploadedUrls: string[] = []
      for (const file of batch) {
        const url = await compressAndUploadImage(file, 'logs')
        uploadedUrls.push(url)
      }
      setImages((prev) => [...prev, ...uploadedUrls].slice(0, 6))
    } catch (err) {
      setError(err instanceof Error ? err.message : '照片上传失败')
    } finally {
      setUploadingCount((c) => Math.max(0, c - batch.length))
    }
  }

  function removeImage(url: string) {
    setImages((prev) => prev.filter((u) => u !== url))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!title.trim() && images.length === 0 && !notes.trim()) {
      setError('请至少填写吃了什么，或上传一张餐食照片')
      return
    }
    setSaving(true)
    try {
      await onSave({
        log_date: logDate,
        meal_type: mealType,
        title: title.trim() || `${MEAL_LABELS[mealType]}打卡`,
        dish_ids: dishIds,
        notes: notes.trim(),
        images,
        eaten_at: eatenAt.trim(),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <Utensils className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-stone-900">
                  {initial ? '编辑餐饮记录' : '记录这一餐'}
                </h2>
                <p className="text-[11px] text-stone-500">随手记下吃了什么，支持附带餐食实拍图</p>
              </div>
            </div>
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
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Meal Type Selector */}
          <div>
            <div className="grid grid-cols-4 gap-2">
              {ALL_MEALS.map((m) => {
                const active = mealType === m
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMealType(m)}
                    className={`h-10 rounded-xl text-sm font-semibold transition cursor-pointer ${
                      active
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

          {/* One-click fill from today's meal plan */}
          {!initial && plannedDishesForSlot.length > 0 && (
            <button
              type="button"
              onClick={applyPlannedDishes}
              className="w-full px-3.5 py-2.5 rounded-xl bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200/90 text-left flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-amber-800 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  按今日菜谱一键填入
                </div>
                <div className="text-xs text-amber-950 truncate mt-0.5">
                  {plannedDishesForSlot.map((d) => d.name).join('、')}
                </div>
              </div>
              <span className="text-xs font-semibold text-amber-700 shrink-0">填入</span>
            </button>
          )}

          {/* What did you eat */}
          <div>
            <label className="block text-sm font-semibold text-stone-800 mb-1.5">
              吃了什么？
            </label>
            <input
              type="text"
              autoFocus
              placeholder={`例如：${
                mealType === 'breakfast'
                  ? '豆浆油条、水煮蛋'
                  : mealType === 'lunch'
                  ? '番茄炒蛋盖饭、紫菜汤'
                  : mealType === 'dinner'
                  ? '西葫芦炒肉、蒜泥茄子'
                  : '酸奶、蓝莓、拿铁'
              }`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/35 focus:border-amber-500"
            />
          </div>

          {/* Quick-pick from Space Dish Library */}
          {dishes.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-500">从菜品库快选（点击追加）</span>
                {dishes.length > 8 && (
                  <input
                    type="text"
                    placeholder="筛选菜名..."
                    value={dishSearch}
                    onChange={(e) => setDishSearch(e.target.value)}
                    className="w-28 h-7 px-2 text-xs rounded-lg border border-stone-200 bg-stone-50 focus:bg-white focus:outline-none focus:border-amber-400"
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                {filteredDishes.map((d) => {
                  const picked = dishIds.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => togglePickDish(d)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                        picked
                          ? 'bg-amber-600 text-white shadow-2xs'
                          : 'bg-stone-100 text-stone-700 hover:bg-amber-50 hover:text-amber-800'
                      }`}
                    >
                      {picked ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 opacity-60" />}
                      {d.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Photo Attachments */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-stone-700">
                餐食照片（{images.length}/6）
              </label>
              {!uploadEnabled && (
                <span className="text-[11px] text-stone-400">
                  在系统管理开启 S3 附件上传后可附带图片
                </span>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />
            {(uploadEnabled || images.length > 0) && (
              <div className="grid grid-cols-3 gap-2">
                {images.map((url) => (
                  <div
                    key={url}
                    className="relative aspect-square rounded-xl overflow-hidden border border-stone-200 bg-stone-100 group"
                  >
                    <img src={url} alt="餐食照片" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removeImage(url)}
                      title="移除照片"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-stone-900/70 hover:bg-red-600 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {uploadEnabled && images.length < 6 && (
                  <button
                    type="button"
                    disabled={uploadingCount > 0}
                    onClick={() => fileInputRef.current?.click()}
                    className="aspect-square rounded-xl border border-dashed border-stone-300 hover:border-amber-400 bg-stone-50/80 hover:bg-amber-50/50 flex flex-col items-center justify-center gap-1 text-stone-500 hover:text-amber-700 transition cursor-pointer"
                  >
                    <Camera className="w-5 h-5" />
                    <span className="text-[11px] font-medium">
                      {uploadingCount > 0 ? '上传中...' : '添加照片'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Date, Time & Notes */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">日期</label>
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-stone-400" />
                用餐时间
              </label>
              <input
                type="time"
                value={eatenAt}
                onChange={(e) => setEatenAt(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-600 mb-1">
              味道 / 地点 / 备注（可选）
            </label>
            <textarea
              rows={2}
              placeholder="比如：自己做的少油版、外食地点、今天吃得很满足..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
            />
          </div>

          {error && (
            <div className="px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="px-5 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] sm:py-3.5 border-t border-stone-100 bg-white shrink-0 grid grid-cols-3 sm:flex sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || uploadingCount > 0}
            className="col-span-2 h-11 sm:h-10 px-6 rounded-xl text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-xs disabled:opacity-50 cursor-pointer"
          >
            {saving ? '保存中...' : uploadingCount > 0 ? '照片上传中...' : '保存记录'}
          </button>
        </div>
      </form>
    </div>
  )
}
