import { useRef } from 'react'

/**
 * Returns +1 when `key` moved forward (string/number comparison), -1 when it moved back,
 * and keeps the last direction otherwise. Computed during render so the remounted,
 * keyed element gets the right animation class on its very first frame.
 */
export function useSlideDirection(key: string): 1 | -1 | 0 {
  const prev = useRef(key)
  const dir = useRef<1 | -1 | 0>(0)
  if (prev.current !== key) {
    dir.current = key > prev.current ? 1 : -1
    prev.current = key
  }
  return dir.current
}
