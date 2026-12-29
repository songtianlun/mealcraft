import { Monitor, Moon, Sun } from 'lucide-react'
import { setThemePref, useThemePref } from '../utils/theme'

const OPTIONS = [
  { id: 'auto', label: '自动', icon: Monitor },
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '深色', icon: Moon },
] as const

export function ThemeSwitch() {
  const pref = useThemePref()
  return (
    <div role="group" aria-label="外观" className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-100">
      {OPTIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => setThemePref(id)}
          aria-pressed={pref === id}
          className={`h-8 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer ${
            pref === id ? 'bg-raised text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {label}
        </button>
      ))}
    </div>
  )
}
