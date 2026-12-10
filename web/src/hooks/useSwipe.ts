import { useRef, type TouchEvent } from 'react'

/**
 * Horizontal swipe detection for touch devices. Vertical scrolling wins whenever the
 * gesture is more vertical than horizontal, so lists stay scrollable.
 * `onDrag` reports the live horizontal offset (0 when released) for rubber-band feedback.
 */
export function useHorizontalSwipe({
  onSwipeLeft,
  onSwipeRight,
  onDrag,
  threshold = 56,
}: {
  onSwipeLeft: () => void
  onSwipeRight: () => void
  onDrag?: (dx: number) => void
  threshold?: number
}) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  const locked = useRef<'x' | 'y' | null>(null)
  const lastDx = useRef(0)

  function reset() {
    start.current = null
    locked.current = null
    lastDx.current = 0
    onDrag?.(0)
  }

  return {
    onTouchStart(e: TouchEvent) {
      if (e.touches.length !== 1) return
      const target = e.target as HTMLElement
      // Let nested horizontal scrollers and form controls keep their own gestures.
      if (target.closest('[data-no-swipe], input, textarea, select')) return
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
      locked.current = null
    },
    onTouchMove(e: TouchEvent) {
      if (!start.current) return
      const dx = e.touches[0].clientX - start.current.x
      const dy = e.touches[0].clientY - start.current.y
      if (!locked.current && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        locked.current = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'
      }
      if (locked.current === 'x') {
        lastDx.current = dx
        // Dampen so the content follows the finger but resists a little.
        onDrag?.(dx * 0.35)
      }
    },
    onTouchEnd() {
      if (start.current && locked.current === 'x') {
        const dx = lastDx.current
        const fast = Date.now() - start.current.t < 250 && Math.abs(dx) > 24
        if (dx <= -threshold || (fast && dx < 0)) onSwipeLeft()
        else if (dx >= threshold || (fast && dx > 0)) onSwipeRight()
      }
      reset()
    },
    onTouchCancel: reset,
  }
}
