import type { ReactNode } from 'react'
import { CheckCircle2, Eye, Info } from 'lucide-react'

/** Consistent page title row: title + optional subtitle on the left, actions on the right. */
export function PageHeader({
  title,
  subtitle,
  badge,
  actions,
}: {
  title: ReactNode
  subtitle?: ReactNode
  badge?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="text-[22px] md:text-2xl font-bold text-stone-900 tracking-tight truncate">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && <p className="text-sm text-stone-500 mt-1 line-clamp-2">{subtitle}</p>}
      </div>
      {actions && <div className="hidden md:flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

/** Mobile floating action button, sits just above the bottom tab bar. */
export function Fab({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="md:hidden fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 h-12 pl-4 pr-5 rounded-full bg-brand-600 text-white text-sm font-semibold shadow-[var(--shadow-brand)] inline-flex items-center gap-1.5 active:scale-95 transition cursor-pointer disabled:opacity-60"
    >
      {icon}
      {label}
    </button>
  )
}

type CalloutTone = 'info' | 'success' | 'readonly'

const CALLOUT_STYLES: Record<CalloutTone, { box: string; icon: ReactNode }> = {
  info: {
    box: 'bg-brand-50 text-brand-900 border-brand-200/70',
    icon: <Info className="w-4 h-4 text-brand-600 shrink-0" />,
  },
  success: {
    box: 'bg-emerald-50 text-emerald-800 border-emerald-200/70',
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />,
  },
  readonly: {
    box: 'bg-sky-50 text-sky-800 border-sky-200/70',
    icon: <Eye className="w-4 h-4 text-sky-600 shrink-0" />,
  },
}

/** Slim inline notice bar. */
export function Callout({
  tone = 'info',
  children,
  action,
}: {
  tone?: CalloutTone
  children: ReactNode
  action?: ReactNode
}) {
  const s = CALLOUT_STYLES[tone]
  return (
    <div
      className={`px-3.5 py-2.5 rounded-xl border text-sm flex items-center gap-2.5 animate-pop-in ${s.box}`}
    >
      {s.icon}
      <div className="flex-1 min-w-0">{children}</div>
      {action}
    </div>
  )
}

/** Centered empty-state block. */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="card px-6 py-14 text-center flex flex-col items-center">
      <div className="w-14 h-14 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mb-4">
        {icon}
      </div>
      <div className="font-semibold text-stone-800">{title}</div>
      {description && (
        <p className="text-sm text-stone-500 mt-1.5 max-w-sm leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function LoadingBlock({ label = '加载中...' }: { label?: string }) {
  return (
    <div className="py-16 flex flex-col items-center gap-3 text-sm text-stone-400">
      <span className="w-6 h-6 rounded-full border-2 border-stone-200 border-t-brand-500 animate-spin" />
      {label}
    </div>
  )
}
