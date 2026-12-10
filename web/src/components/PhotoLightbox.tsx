import { useEffect } from 'react'
import { X } from 'lucide-react'

export function PhotoLightbox({ url, alt = '餐食照片大图', onClose }: { url: string; alt?: string; onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-stone-950/85 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out animate-[fade-in_0.15s_ease-out]"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭"
        className="absolute top-[calc(1rem+env(safe-area-inset-top))] right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={url}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[88dvh] rounded-2xl shadow-2xl object-contain animate-pop-in"
      />
    </div>
  )
}
