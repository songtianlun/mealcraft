import { User, Users } from 'lucide-react'
import type { MealLog } from '../types'
import { isFamilyMeal, type DinerMember } from '../utils/diners'
import { formatFullStamp, formatStamp } from '../utils/date'

// Warm, distinguishable tones so each family member keeps a recognisable colour.
const AVATAR_TONES = [
  'bg-orange-100 text-orange-700 ring-orange-200/70',
  'bg-rose-100 text-rose-700 ring-rose-200/70',
  'bg-amber-100 text-amber-800 ring-amber-200/70',
  'bg-emerald-100 text-emerald-700 ring-emerald-200/70',
  'bg-sky-100 text-sky-700 ring-sky-200/70',
  'bg-violet-100 text-violet-700 ring-violet-200/70',
  'bg-teal-100 text-teal-700 ring-teal-200/70',
  'bg-pink-100 text-pink-700 ring-pink-200/70',
]

function toneFor(seed: string | number): string {
  const str = String(seed)
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

export function MemberAvatar({
  name,
  seed,
  size = 'sm',
  className = '',
}: {
  name?: string
  /** Stable key for colour (user id); falls back to the name. */
  seed?: number
  size?: 'xs' | 'sm' | 'md'
  className?: string
}) {
  const label = (name || '?').trim()
  const char = label.slice(0, 1).toUpperCase() || '?'
  const dim = size === 'xs' ? 'w-4 h-4 text-[9px]' : size === 'sm' ? 'w-5 h-5 text-[10px]' : 'w-7 h-7 text-xs'
  return (
    <span
      title={label}
      className={`${dim} ${toneFor(seed ?? label)} rounded-full ring-1 font-semibold inline-flex items-center justify-center shrink-0 leading-none ${className}`}
    >
      {char}
    </span>
  )
}

/** True when someone (or the author, later) changed the log after creating it. */
export function wasEdited(log: MealLog): boolean {
  if (log.updated_by && log.updated_by !== log.user_id) return true
  const created = new Date(log.created_at).getTime()
  const updated = new Date(log.updated_at).getTime()
  return Number.isFinite(created) && Number.isFinite(updated) && updated - created > 60_000
}

function editorName(log: MealLog): string {
  if (log.updated_by && log.updated_by !== log.user_id) return log.updater_name || '家人'
  return log.author_name || ''
}

/**
 * "妈妈 记录 · 爸爸 修改" attribution. `compact` collapses to avatars only (hover/long-press
 * for names) for dense lists; `detailed` adds timestamps.
 */
export function LogAttribution({
  log,
  variant = 'inline',
}: {
  log: MealLog
  variant?: 'inline' | 'compact' | 'detailed'
}) {
  const edited = wasEdited(log)
  const otherEditor = Boolean(log.updated_by && log.updated_by !== log.user_id)
  const author = log.author_name || '家人'
  const editor = editorName(log)
  const tooltip = `${author} 记录于 ${formatFullStamp(log.created_at)}${
    edited ? `\n${editor || author} 修改于 ${formatFullStamp(log.updated_at)}` : ''
  }`

  if (variant === 'compact') {
    return (
      <span className="inline-flex items-center shrink-0" title={tooltip}>
        <MemberAvatar name={author} seed={log.user_id} size="xs" />
        {otherEditor && (
          <MemberAvatar
            name={editor}
            seed={log.updated_by}
            size="xs"
            className="-ml-1 ring-2 ring-white"
          />
        )}
      </span>
    )
  }

  if (variant === 'detailed') {
    return (
      <div className="space-y-2 text-sm">
        <div className="flex items-center gap-2.5">
          <MemberAvatar name={author} seed={log.user_id} size="md" />
          <div className="min-w-0">
            <div className="text-stone-800">
              <span className="font-semibold">{author}</span> 记录
            </div>
            <div className="text-xs text-stone-400 tabular-nums">{formatFullStamp(log.created_at)}</div>
          </div>
        </div>
        {edited && (
          <div className="flex items-center gap-2.5">
            <MemberAvatar name={editor || author} seed={otherEditor ? log.updated_by : log.user_id} size="md" />
            <div className="min-w-0">
              <div className="text-stone-800">
                <span className="font-semibold">{editor || author}</span> 最后修改
              </div>
              <div className="text-xs text-stone-400 tabular-nums">{formatFullStamp(log.updated_at)}</div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <span className="inline-flex items-start gap-1.5 min-w-0" title={tooltip}>
      <MemberAvatar name={author} seed={log.user_id} size="xs" />
      <span className="min-w-0 leading-4">
        <span className="text-stone-500">{author}</span>
        {' 记录'}
        {edited && (
          <>
            <span className="mx-1 text-stone-300">·</span>
            {otherEditor ? <span className="text-stone-500">{editor}</span> : null}
            {otherEditor ? ' 修改于 ' : '修改于 '}
            <span className="tabular-nums">{formatStamp(log.updated_at)}</span>
          </>
        )}
      </span>
    </span>
  )
}

/**
 * "Who ate" tag: 全家 for a shared family meal, otherwise the diners' names. Hidden in
 * single-member spaces (every meal is personal there) and for legacy logs without diners.
 * `compact` shows a short label for dense lists.
 */
export function DinerTag({
  log,
  members,
  variant = 'inline',
}: {
  log: MealLog
  members: DinerMember[]
  variant?: 'inline' | 'compact' | 'detailed'
}) {
  const diners = log.diners || []
  if (members.length < 2 || diners.length === 0) return null
  const family = isFamilyMeal(log.diner_ids, members)
  const names = diners.map((d) => d.name)
  const full = family ? `全家一起吃（${names.join('、')}）` : `${names.join('、')} 吃的`

  if (variant === 'compact') {
    const label = family ? '全家' : names.length > 2 ? `${names[0]}等${names.length}人` : names.join('、')
    return (
      <span title={full} className="inline-flex items-center gap-0.5 min-w-0 text-stone-500">
        {family || names.length > 1 ? <Users className="w-3 h-3 shrink-0" /> : <User className="w-3 h-3 shrink-0" />}
        <span className="truncate">{label}</span>
      </span>
    )
  }

  if (variant === 'detailed') {
    return (
      <div className="flex items-center gap-2.5 text-sm">
        <span className="flex -space-x-1.5 shrink-0">
          {diners.slice(0, 5).map((d) => (
            <MemberAvatar key={d.user_id} name={d.name} seed={d.user_id} size="md" className="ring-2 ring-white" />
          ))}
        </span>
        <div className="min-w-0 text-stone-800">
          {family ? (
            <>
              <span className="font-semibold">全家</span>一起吃
              <div className="text-xs text-stone-400 truncate">{names.join('、')}</div>
            </>
          ) : (
            <>
              <span className="font-semibold">{names.join('、')}</span>
              {names.length > 1 ? ' 一起吃' : ' 个人用餐'}
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <span
      title={full}
      className={`inline-flex items-center gap-1 h-5 pl-0.5 pr-1.5 rounded-full text-[11px] font-medium min-w-0 ${
        family ? 'bg-brand-50 text-brand-700' : 'bg-stone-100 text-stone-600'
      }`}
    >
      {family ? (
        <Users className="w-3.5 h-3.5 ml-0.5 shrink-0" />
      ) : (
        <span className="flex -space-x-1 shrink-0">
          {diners.slice(0, 3).map((d) => (
            <MemberAvatar key={d.user_id} name={d.name} seed={d.user_id} size="xs" className="ring-1 ring-white" />
          ))}
        </span>
      )}
      <span className="truncate">{family ? '全家' : names.join('、')}</span>
    </span>
  )
}
