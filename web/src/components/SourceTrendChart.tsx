import { useState } from 'react'
import type { SourceCounts } from '../types'

/** Fill and name of each meal source, in stacking order from the baseline up. */
export const SOURCE_SERIES: { key: keyof SourceCounts; label: string; fill: string }[] = [
  { key: 'homemade', label: '自己做', fill: 'bg-primary' },
  { key: 'takeout', label: '外卖', fill: 'bg-violet-500' },
  { key: 'unlinked', label: '未关联菜品', fill: 'bg-stone-300' },
]

export interface TrendBucket extends SourceCounts {
  key: string
  /** Short axis label. */
  tick: string
  /** Full label for the tooltip. */
  title: string
}

const total = (b: SourceCounts) => b.homemade + b.takeout + b.unlinked

/** Smallest round axis maximum that splits into two whole-number halves. */
function axisMax(value: number): number {
  for (let scale = 1; ; scale *= 10) {
    for (const step of [2, 4, 6, 8, 10, 12, 16]) {
      if (step * scale >= value) return step * scale
    }
  }
}

/** Stacked columns of meals per bucket, split by source. Hover, tap or focus a column for its numbers. */
export function SourceTrendChart({ buckets }: { buckets: TrendBucket[] }) {
  const [active, setActive] = useState<number | null>(null)
  const max = axisMax(Math.max(2, ...buckets.map(total)))
  // Label at most ~6 buckets so ticks never collide on phones; the newest one is always labelled.
  const every = Math.ceil(buckets.length / 6)
  const current = active !== null ? buckets[active] : undefined
  const center = active !== null ? ((active + 0.5) / buckets.length) * 100 : 0

  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        {SOURCE_SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <i className={`w-2.5 h-2.5 rounded-[3px] ${s.fill}`} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <div className="relative w-6 h-44 shrink-0 text-[11px] text-stone-500 tabular-nums" aria-hidden>
          {[max, max / 2, 0].map((v) => (
            <span key={v} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(v / max) * 100}%` }}>
              {v}
            </span>
          ))}
        </div>
        <div className="relative flex-1 min-w-0" onMouseLeave={() => setActive(null)}>
          <div className="relative h-44">
            {[1, 0.5, 0].map((f) => (
              <span
                key={f}
                aria-hidden
                className="absolute inset-x-0 h-px bg-stone-200/80"
                style={{ bottom: `${f * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 flex">
              {buckets.map((b, i) => {
                const segments = SOURCE_SERIES.filter((s) => b[s.key] > 0)
                return (
                  <button
                    key={b.key}
                    type="button"
                    aria-label={`${b.title}，${
                      segments.map((s) => `${s.label} ${b[s.key]} 餐`).join('，') || '没有记录'
                    }`}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    onClick={() => setActive(i)}
                    className={`flex-1 min-w-0 h-full flex justify-center items-end rounded-md transition-colors ${
                      active === i ? 'bg-stone-500/10' : ''
                    }`}
                  >
                    <span
                      className="w-[68%] max-w-6 flex flex-col-reverse gap-0.5"
                      style={{ height: `${(total(b) / max) * 100}%` }}
                    >
                      {segments.map((s, si) => (
                        <span
                          key={s.key}
                          className={`w-full min-h-0 basis-0 ${s.fill} ${si === segments.length - 1 ? 'rounded-t' : ''}`}
                          style={{ flexGrow: b[s.key] }}
                        />
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex h-5 mt-1.5 text-[11px] text-stone-500 tabular-nums" aria-hidden>
            {buckets.map((b, i) => (
              <span key={b.key} className="flex-1 min-w-0 flex justify-center whitespace-nowrap">
                {(buckets.length - 1 - i) % every === 0 && b.tick}
              </span>
            ))}
          </div>
          {current && (
            <div
              aria-hidden
              className="absolute z-10 bottom-full mb-1 pointer-events-none w-40 rounded-xl bg-surface border border-stone-200 shadow-[var(--shadow-float)] px-3 py-2 text-xs"
              style={{ left: `clamp(0px, calc(${center}% - 5rem), calc(100% - 10rem))` }}
            >
              <div className="text-stone-500 mb-1">{current.title}</div>
              {SOURCE_SERIES.map((s) => (
                <div key={s.key} className="flex items-center gap-1.5 leading-5">
                  <i className={`w-2.5 h-0.5 rounded-full ${s.fill}`} />
                  <b className="font-semibold text-stone-900 tabular-nums">{current[s.key]}</b>
                  <span className="text-stone-500">{s.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
