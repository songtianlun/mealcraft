import { useSyncExternalStore } from 'react'

export type ThemePref = 'auto' | 'light' | 'dark'

// index.html applies the same key before first paint.
const KEY = 'mealcraft_theme'
const CANVAS = { light: '#faf7f6', dark: '#131110' }
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto' // storage blocked
  }
}

let pref = read()

function apply() {
  const theme = pref === 'dark' || (pref === 'auto' && systemDark.matches) ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CANVAS[theme])
}

systemDark.addEventListener('change', apply)
window.addEventListener('storage', (e) => {
  if (e.key !== KEY && e.key !== null) return
  pref = read()
  apply()
  listeners.forEach((l) => l())
})

export function setThemePref(next: ThemePref) {
  pref = next
  try {
    if (next === 'auto') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {
    // Still applies for this visit.
  }
  apply()
  listeners.forEach((l) => l())
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => pref
  )
}
