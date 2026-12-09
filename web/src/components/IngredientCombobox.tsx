import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import type { IngredientKind, IngredientOption } from '../types'

interface IngredientComboboxProps {
  value: string
  preferredKind: IngredientKind
  options: IngredientOption[]
  usedLowerNames: Set<string>
  autoFocus?: boolean
  placeholder?: string
  onChangeText: (text: string) => void
  onSelectExisting: (item: IngredientOption) => void
  onSelectCreateNew: (name: string) => void
}

interface DropdownRect {
  top?: number
  bottom?: number
  left: number
  width: number
  maxHeight: number
}

export function IngredientCombobox({
  value,
  preferredKind,
  options,
  usedLowerNames,
  autoFocus,
  placeholder = '选择或输入原料...',
  onChangeText,
  onSelectExisting,
  onSelectCreateNew,
}: IngredientComboboxProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [rect, setRect] = useState<DropdownRect | null>(null)

  const trimmed = value.trim()
  const lowerTrimmed = trimmed.toLowerCase()

  const exactMatch = useMemo(
    () => (lowerTrimmed ? options.find((o) => o.name.trim().toLowerCase() === lowerTrimmed) : undefined),
    [options, lowerTrimmed]
  )

  const filtered = useMemo(() => {
    const list = lowerTrimmed
      ? options.filter((o) => o.name.toLowerCase().includes(lowerTrimmed))
      : [...options]

    list.sort((a, b) => {
      if (lowerTrimmed) {
        const aExact = a.name.toLowerCase() === lowerTrimmed ? 0 : 1
        const bExact = b.name.toLowerCase() === lowerTrimmed ? 0 : 1
        if (aExact !== bExact) return aExact - bExact

        const aPrefix = a.name.toLowerCase().startsWith(lowerTrimmed) ? 0 : 1
        const bPrefix = b.name.toLowerCase().startsWith(lowerTrimmed) ? 0 : 1
        if (aPrefix !== bPrefix) return aPrefix - bPrefix
      } else {
        const aPref = a.kind === preferredKind ? 0 : 1
        const bPref = b.kind === preferredKind ? 0 : 1
        if (aPref !== bPref) return aPref - bPref
      }
      if (b.usage_count !== a.usage_count) return b.usage_count - a.usage_count
      return a.name.localeCompare(b.name, 'zh-CN')
    })

    return list.slice(0, 80)
  }, [options, lowerTrimmed, preferredKind])

  const showCreateOption = trimmed.length > 0 && !exactMatch
  const totalItems = filtered.length + (showCreateOption ? 1 : 0)

  useEffect(() => {
    setActiveIndex(0)
  }, [lowerTrimmed, open])

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus()
      setOpen(true)
    }
  }, [autoFocus])

  function updatePosition() {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const viewportH = window.innerHeight
    const viewportW = window.innerWidth
    const spaceBelow = viewportH - r.bottom - 12
    const spaceAbove = r.top - 12
    const width = Math.min(Math.max(r.width, 220), viewportW - 24)
    const left = Math.min(Math.max(12, r.left), viewportW - width - 12)

    if (spaceBelow < 200 && spaceAbove > spaceBelow) {
      setRect({
        bottom: viewportH - r.top + 6,
        left,
        width,
        maxHeight: Math.min(260, Math.max(120, spaceAbove - 8)),
      })
    } else {
      setRect({
        top: r.bottom + 6,
        left,
        width,
        maxHeight: Math.min(260, Math.max(120, spaceBelow - 8)),
      })
    }
  }

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const onScrollOrResize = () => updatePosition()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: MouseEvent | TouchEvent) {
      const target = e.target as Node | null
      if (!target) return
      if (inputRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
    }
  }, [open])

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true)
      return
    }
    if (!open) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (totalItems > 0) setActiveIndex((prev) => (prev + 1) % totalItems)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (totalItems > 0) setActiveIndex((prev) => (prev - 1 + totalItems) % totalItems)
    } else if (e.key === 'Enter') {
      if (totalItems === 0) return
      e.preventDefault()
      if (activeIndex < filtered.length) {
        onSelectExisting(filtered[activeIndex])
        setOpen(false)
      } else if (showCreateOption) {
        onSelectCreateNew(trimmed)
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const menu =
    open && rect
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              width: rect.width,
              maxHeight: rect.maxHeight,
            }}
            className="z-[80] bg-white rounded-xl border border-stone-200 shadow-xl overflow-y-auto py-1"
          >
            {filtered.map((item, idx) => {
              const isSelected = exactMatch?.id === item.id
              const isAlreadyUsed = usedLowerNames.has(item.name.trim().toLowerCase()) && !isSelected
              const isActive = idx === activeIndex
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelectExisting(item)
                    setOpen(false)
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-sm transition cursor-pointer ${
                    isActive ? 'bg-brand-50/90 text-stone-900' : 'text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                        item.kind === 'seasoning'
                          ? 'bg-brand-100 text-brand-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {item.kind === 'seasoning' ? '料' : '菜'}
                    </span>
                    <span className="truncate font-medium">{item.name}</span>
                    {isAlreadyUsed && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 shrink-0">
                        已添加·合并
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-stone-400 font-medium">{item.unit}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-brand-600" />}
                  </div>
                </button>
              )
            })}

            {showCreateOption && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelectCreateNew(trimmed)
                  setOpen(false)
                }}
                onMouseEnter={() => setActiveIndex(filtered.length)}
                className={`w-full px-3 py-2.5 text-left flex items-center gap-2 text-sm transition cursor-pointer ${
                  filtered.length > 0 ? 'border-t border-stone-100 mt-0.5' : ''
                } ${
                  activeIndex === filtered.length
                    ? 'bg-brand-50 text-brand-900'
                    : 'text-brand-800 hover:bg-brand-50/70'
                }`}
              >
                <span className="w-5 h-5 rounded-md bg-brand-100 text-brand-700 flex items-center justify-center shrink-0">
                  <Plus className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="font-medium truncate">新建原料「{trimmed}」</div>
                  <div className="text-[11px] text-brand-700/80">自动创建并可选择单位</div>
                </div>
              </button>
            )}

            {filtered.length === 0 && !showCreateOption && (
              <div className="px-3 py-4 text-center text-xs text-stone-400">
                暂无历史原料，直接输入名称即可新建
              </div>
            )}
          </div>,
          document.body
        )
      : null

  return (
    <div className="relative flex-1 min-w-0">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onChangeText(e.target.value)
          setOpen(true)
        }}
        onKeyDown={handleKeyDown}
        className="w-full h-10 sm:h-9 pl-2.5 pr-12 text-sm rounded-lg border border-stone-300 bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {value && (
          <button
            type="button"
            tabIndex={-1}
            title="清空"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChangeText('')
              setOpen(true)
              inputRef.current?.focus()
            }}
            className="p-1 rounded text-stone-400 hover:text-stone-600 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          title="展开原料列表"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setOpen((prev) => !prev)
            inputRef.current?.focus()
          }}
          className="p-1 rounded text-stone-400 hover:text-stone-600 cursor-pointer"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {menu}
    </div>
  )
}
