import { useRef } from 'react'
import { Camera, ImagePlus, Loader2, X } from 'lucide-react'

export const MAX_MEAL_PHOTOS = 6

interface MealPhotoPickerProps {
  images: string[]
  /** Local object URLs of photos still being uploaded, shown right after the saved ones. */
  pending: string[]
  /** Local preview for a just-uploaded photo, so it isn't downloaded again. */
  previewFor: (url: string) => string
  uploadEnabled: boolean
  onAddFiles: (files: File[]) => void
  onRemove: (url: string) => void
}

/**
 * Photo area at the top of the meal log form: large capture targets while empty, then the first
 * photo as a cover with the rest as thumbnails. The camera shortcut only shows on touch devices,
 * where `capture` opens the camera directly.
 */
export function MealPhotoPicker({
  images,
  pending,
  previewFor,
  uploadEnabled,
  onAddFiles,
  onRemove,
}: MealPhotoPickerProps) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const albumRef = useRef<HTMLInputElement>(null)
  const uploading = pending.length > 0
  const items = [
    ...images.map((url) => ({ src: previewFor(url), url })),
    ...pending.map((src) => ({ src, url: '' })),
  ]
  const canAdd = uploadEnabled && items.length < MAX_MEAL_PHOTOS

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length > 0) onAddFiles(files)
  }

  if (!uploadEnabled && items.length === 0) {
    return <p className="text-[11px] text-stone-400">在系统管理开启 S3 附件上传后可附带餐食照片</p>
  }

  const pill =
    'h-9 px-3 rounded-full bg-stone-900/65 hover:bg-stone-900/80 text-white text-xs font-semibold items-center gap-1.5 backdrop-blur-sm transition cursor-pointer disabled:opacity-60'

  return (
    <div>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={handleChange} className="hidden" />
      <input
        ref={albumRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        onChange={handleChange}
        className="hidden"
      />

      {items.length === 0 ? (
        <div className="grid grid-cols-1 pointer-coarse:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="hidden pointer-coarse:flex h-40 rounded-2xl bg-brand-600 active:bg-brand-700 text-white flex-col items-center justify-center gap-2.5 transition cursor-pointer"
          >
            <Camera className="w-9 h-9" strokeWidth={1.75} />
            <span className="text-[15px] font-semibold">拍照</span>
          </button>
          <button
            type="button"
            onClick={() => albumRef.current?.click()}
            className="h-40 rounded-2xl border-2 border-dashed border-brand-200 hover:border-brand-400 bg-brand-50/60 hover:bg-brand-50 text-brand-800 flex flex-col items-center justify-center gap-2.5 transition cursor-pointer"
          >
            <ImagePlus className="w-9 h-9 text-brand-600" strokeWidth={1.75} />
            <span className="text-[15px] font-semibold">从相册选择</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-2">
          {items.map(({ src, url }, i) => (
            <div
              key={src}
              className={`relative overflow-hidden bg-stone-100 ${
                i === 0 ? 'col-span-5 aspect-[4/3] sm:aspect-[16/9] rounded-2xl' : 'aspect-square rounded-xl'
              }`}
            >
              <img src={src} alt={`餐食照片 ${i + 1}`} className="w-full h-full object-cover" />
              {url ? (
                <button
                  type="button"
                  onClick={() => onRemove(url)}
                  title="移除照片"
                  aria-label={`移除照片 ${i + 1}`}
                  className={`absolute rounded-full bg-stone-900/65 hover:bg-red-600 text-white flex items-center justify-center cursor-pointer ${
                    i === 0 ? 'top-2.5 right-2.5 w-9 h-9' : 'top-1 right-1 w-7 h-7'
                  }`}
                >
                  <X className={i === 0 ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
                </button>
              ) : (
                <div className="absolute inset-0 bg-stone-900/35 text-white flex items-center justify-center">
                  <Loader2 className={`animate-spin ${i === 0 ? 'w-8 h-8' : 'w-5 h-5'}`} />
                </div>
              )}
              {i === 0 && (
                <div className="absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
                  <span className="h-7 px-2.5 rounded-full bg-stone-900/65 text-white text-xs font-medium tabular-nums inline-flex items-center">
                    {items.length}/{MAX_MEAL_PHOTOS}
                  </span>
                  {canAdd && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => cameraRef.current?.click()}
                        className={`hidden pointer-coarse:inline-flex ${pill}`}
                      >
                        <Camera className="w-4 h-4" />
                        再拍一张
                      </button>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => albumRef.current?.click()}
                        className={`inline-flex ${pill}`}
                      >
                        <ImagePlus className="w-4 h-4" />
                        添加
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
