import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, Clock, Plus, Sparkles, Users, Utensils, X } from 'lucide-react'
import {
  ALL_MEALS,
  MEAL_LABELS,
  type Dish,
  type EatenAtSource,
  type MealLog,
  type MealLogInput,
  type MealType,
} from '../types'
import { isFamilyMeal, loadDinerPreference, saveDinerPreference, type DinerMember } from '../utils/diners'
import { compressAndUploadImage } from '../utils/imageUpload'
import { readPhotoTakenAt, type PhotoTakenAt } from '../utils/photoTime'
import { MemberAvatar } from './MemberAvatar'

interface MealLogModalProps {
  initial?: MealLog | null
  defaultDate: string
  defaultMealType: MealType
  dishes: Dish[]
  plannedDishesForSlot?: { dishId: number; name: string }[]
  uploadEnabled: boolean
  /** Space members for the "who ate" picker; the picker is hidden with fewer than two. */
  members: DinerMember[]
  meId: number
  spaceId: number
  onClose: () => void
  onSave: (
    payload: MealLogInput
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
  members,
  meId,
  spaceId,
  onClose,
  onSave,
}: MealLogModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [logDate, setLogDate] = useState(initial?.log_date || defaultDate)
  const [mealType, setMealType] = useState<MealType>(initial?.meal_type || defaultMealType)
  const [eatenAt, setEatenAt] = useState(initial?.eaten_at || currentHHMM())
  // Where the date/time came from. Photos may fill it in, but never over a time someone picked
  // by hand. Legacy edits ('' source with a saved time) are treated as manual to be safe.
  const [timeSource, setTimeSource] = useState<EatenAtSource>(() => {
    if (!initial) return 'auto'
    if (initial.eaten_at_source) return initial.eaten_at_source
    return initial.eaten_at ? 'manual' : 'auto'
  })
  const photoTimes = useRef(new Map<string, PhotoTakenAt>())
  const showDiners = members.length > 1
  const [dinerIds, setDinerIds] = useState<number[]>(() => {
    if (initial) return initial.diner_ids || []
    return loadDinerPreference(spaceId, members, meId)
  })
  const [dinersTouched, setDinersTouched] = useState(false)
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
        // Read EXIF from the original: compression re-encodes and strips it.
        const takenAt = await readPhotoTakenAt(file)
        const url = await compressAndUploadImage(file, 'logs')
        if (takenAt) photoTimes.current.set(url, takenAt)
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

  // Follow the earliest attached photo's capture time (date + time) unless set by hand.
  // Re-runs as photos are added/removed; a manual edit at any point stops it for good.
  useEffect(() => {
    if (timeSource === 'manual') return
    let earliest: PhotoTakenAt | null = null
    for (const u of images) {
      const t = photoTimes.current.get(u)
      if (t && (!earliest || t.key < earliest.key)) earliest = t
    }
    if (!earliest) return
    setLogDate(earliest.date)
    setEatenAt(earliest.time)
    setTimeSource('photo')
  }, [images, timeSource])

  function toggleDiner(id: number) {
    setDinersTouched(true)
    setDinerIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id)
        return next.length > 0 ? next : prev // someone has to have eaten it
      }
      return [...prev, id]
    })
  }

  function pickFamily() {
    setDinersTouched(true)
    setDinerIds(members.map((m) => m.id))
  }

  const family = isFamilyMeal(dinerIds, members)
  const dinerSummary = useMemo(() => {
    if (dinerIds.length === 0) return '未指定（旧记录）'
    if (family) return '全家一起吃'
    const names = dinerIds.map((id) => (id === meId ? '我' : members.find((m) => m.id === id)?.name || '家人'))
    if (names.length === 1) return names[0] === '我' ? '我自己吃的' : `${names[0]} 自己吃的`
    return `${names.join('、')} 一起吃`
  }, [dinerIds, family, members, meId])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!title.trim() && images.length === 0 && !notes.trim()) {
      setError('请至少填写吃了什么，或上传一张餐食照片')
      return
    }
    // Only send diners when the picker is shown and has a value; for legacy logs left untouched
    // this keeps them unspecified, and the server defaults new logs to the author.
    const sendDiners = showDiners && dinerIds.length > 0 && (!initial || dinersTouched || initial.diner_ids.length > 0)
    setSaving(true)
    try {
      if (!initial && showDiners) saveDinerPreference(spaceId, dinerIds, members)
      await onSave({
        log_date: logDate,
        meal_type: mealType,
        title: title.trim() || `${MEAL_LABELS[mealType]}打卡`,
        dish_ids: dishIds,
        notes: notes.trim(),
        images,
        eaten_at: eatenAt.trim(),
        eaten_at_source: eatenAt.trim() ? timeSource : '',
        ...(sendDiners ? { diner_ids: dinerIds } : {}),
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
      className="overlay"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="sheet sm:max-w-xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center">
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

          {/* Who ate: personal vs. shared family meal */}
          {showDiners && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-sm font-semibold text-stone-800">谁吃的？</label>
                <span className="text-[11px] text-stone-400 truncate">{dinerSummary}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={pickFamily}
                  aria-pressed={family}
                  className={`h-8 pl-2 pr-3 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
                    family
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  全家
                </button>
                <span className="w-px h-5 bg-stone-200 self-center mx-0.5" />
                {members.map((m) => {
                  const on = dinerIds.includes(m.id)
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleDiner(m.id)}
                      aria-pressed={on}
                      className={`h-8 pl-1 pr-3 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 border transition cursor-pointer ${
                        on
                          ? 'bg-brand-50 border-brand-300 text-brand-800'
                          : 'bg-white border-stone-200 text-stone-500 hover:border-stone-300'
                      }`}
                    >
                      <MemberAvatar name={m.name} seed={m.id} size="sm" className={on ? '' : 'opacity-50'} />
                      {m.id === meId ? '我' : m.name}
                      {on && !family && <Check className="w-3 h-3" />}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* One-click fill from today's meal plan */}
          {!initial && plannedDishesForSlot.length > 0 && (
            <button
              type="button"
              onClick={applyPlannedDishes}
              className="w-full px-3.5 py-2.5 rounded-xl bg-brand-50/90 hover:bg-brand-100/80 border border-brand-200/90 text-left flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-brand-800 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-brand-600" />
                  按今日菜谱一键填入
                </div>
                <div className="text-xs text-brand-950 truncate mt-0.5">
                  {plannedDishesForSlot.map((d) => d.name).join('、')}
                </div>
              </div>
              <span className="text-xs font-semibold text-brand-700 shrink-0">填入</span>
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
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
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
                    className="w-28 h-7 px-2 text-xs rounded-lg border border-stone-200 bg-stone-50 focus:bg-white focus:outline-none focus:border-brand-400"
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
                          ? 'bg-brand-600 text-white shadow-2xs'
                          : 'bg-stone-100 text-stone-700 hover:bg-brand-50 hover:text-brand-800'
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
                    className="aspect-square rounded-xl border border-dashed border-stone-300 hover:border-brand-400 bg-stone-50/80 hover:bg-brand-50/50 flex flex-col items-center justify-center gap-1 text-stone-500 hover:text-brand-700 transition cursor-pointer"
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
                onChange={(e) => {
                  setLogDate(e.target.value)
                  setTimeSource('manual')
                }}
                className="w-full h-10 px-3 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:border-brand-500"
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
                onChange={(e) => {
                  setEatenAt(e.target.value)
                  setTimeSource('manual')
                }}
                className="w-full h-10 px-3 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:border-brand-500"
              />
            </div>
            {timeSource === 'photo' && (
              <p className="col-span-2 -mt-1.5 text-[11px] text-brand-700 inline-flex items-center gap-1">
                <Camera className="w-3 h-3" />
                已按照片拍摄时间填入，手动修改后不再自动更新
              </p>
            )}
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
              className="w-full px-3.5 py-2 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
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
            className="col-span-2 h-11 sm:h-10 px-6 rounded-xl text-sm font-semibold bg-brand-600 hover:bg-brand-700 text-white shadow-xs disabled:opacity-50 cursor-pointer"
          >
            {saving ? '保存中...' : uploadingCount > 0 ? '照片上传中...' : '保存记录'}
          </button>
        </div>
      </form>
    </div>
  )
}
