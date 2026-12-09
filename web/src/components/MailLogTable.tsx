import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, History, MinusCircle, RefreshCw } from 'lucide-react'
import { MAIL_KIND_LABELS, MAIL_STATUS_LABELS, type MailKind, type MailLog, type MailStatus } from '../types'

const PAGE_SIZE = 20

const STATUS_STYLE: Record<MailStatus, { cls: string; icon: typeof CheckCircle2 }> = {
  success: { cls: 'bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
  failed: { cls: 'bg-red-50 text-red-700', icon: AlertCircle },
  skipped: { cls: 'bg-stone-100 text-stone-600', icon: MinusCircle },
}

export function formatDateTime(iso?: string, timeZone?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  if (timeZone) {
    try {
      // sv-SE yields "YYYY-MM-DD HH:mm" in the requested zone.
      return new Intl.DateTimeFormat('sv-SE', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d)
    } catch {
      /* unknown zone: fall back to browser local time */
    }
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function MailStatusChip({ status }: { status: MailStatus }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.skipped
  const Icon = s.icon
  return (
    <span className={`chip ${s.cls} shrink-0`}>
      <Icon className="w-3 h-3" />
      {MAIL_STATUS_LABELS[status] || status}
    </span>
  )
}

interface MailLogTableProps {
  title?: string
  showSpace?: boolean
  kinds: MailKind[]
  load: (params: { kind?: string; status?: string; limit: number; offset: number }) => Promise<{
    logs: MailLog[]
    total: number
  }>
  refreshKey?: number
}

/** Filterable, paginated mail audit log list shared by the space page and the admin console. */
export function MailLogTable({ title = '发送记录', showSpace, kinds, load, refreshKey }: MailLogTableProps) {
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [logs, setLogs] = useState<MailLog[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchPage = useCallback(
    async (offset: number) => {
      setLoading(true)
      setError('')
      try {
        const res = await load({ kind, status, limit: PAGE_SIZE, offset })
        setTotal(res.total)
        setLogs((prev) => (offset === 0 ? res.logs : [...prev, ...res.logs]))
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载发送记录失败')
      } finally {
        setLoading(false)
      }
    },
    [kind, status, load]
  )

  useEffect(() => {
    void fetchPage(0)
  }, [fetchPage, refreshKey])

  return (
    <section className="card p-5 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-brand-600" />
          <h2 className="font-semibold text-stone-900">{title}</h2>
          <span className="text-xs text-stone-400">共 {total} 条</span>
        </div>
        <div className="flex items-center gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="field h-9 w-auto text-sm py-0">
            <option value="">全部类型</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {MAIL_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="field h-9 w-auto text-sm py-0">
            <option value="">全部状态</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
            <option value="skipped">已跳过</option>
          </select>
          <button type="button" onClick={() => void fetchPage(0)} className="btn-icon" aria-label="刷新">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {logs.length === 0 && !loading ? (
        <div className="py-10 text-center text-sm text-stone-400">暂无发送记录</div>
      ) : (
        <div className="border border-stone-200/80 rounded-xl overflow-hidden divide-y divide-stone-100">
          {logs.map((l) => (
            <div key={l.id} className="px-4 py-3 bg-white flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4">
              <div className="flex items-center gap-2 sm:w-40 shrink-0 text-xs text-stone-500 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-stone-400" />
                {formatDateTime(l.created_at)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <MailStatusChip status={l.status} />
                  <span className="chip bg-brand-50 text-brand-800">{MAIL_KIND_LABELS[l.kind] || l.kind}</span>
                  <span className="chip bg-stone-100 text-stone-500">
                    {l.trigger === 'schedule' ? '定时' : '手动'}
                    {l.attempt > 1 ? ` · 第 ${l.attempt} 次` : ''}
                  </span>
                  {showSpace && l.space_name && (
                    <span className="chip bg-sky-50 text-sky-700">{l.space_name}</span>
                  )}
                </div>
                <div className="text-sm text-stone-900 font-medium mt-1 truncate">{l.subject || '（未生成邮件）'}</div>
                <div className="text-xs text-stone-500 mt-0.5 break-all">
                  收件人：{l.recipients.length ? l.recipients.join('、') : '—'}
                  {l.triggered_by_name ? ` · 操作人：${l.triggered_by_name}` : ''}
                  {l.duration_ms > 0 ? ` · ${l.duration_ms} ms` : ''}
                </div>
                {l.error && <div className="text-xs text-red-600 mt-1 break-all">{l.error}</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {logs.length < total && (
        <div className="text-center">
          <button type="button" disabled={loading} onClick={() => void fetchPage(logs.length)} className="btn btn-ghost btn-sm">
            {loading ? '加载中...' : '加载更多'}
          </button>
        </div>
      )}
    </section>
  )
}
