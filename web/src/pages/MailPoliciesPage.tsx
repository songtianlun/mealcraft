import { useCallback, useEffect, useMemo, useState } from 'react'
import { AtSign, BarChart3, BellRing, CalendarClock, Check, Mail, Send, Users } from 'lucide-react'
import { api } from '../api/client'
import { MailLogTable, MailStatusChip, formatDateTime } from '../components/MailLogTable'
import { Callout, LoadingBlock, PageHeader } from '../components/ui'
import {
  WEEKDAY_LABELS,
  type MailKind,
  type MailPolicy,
  type MailPolicyKind,
  type MailRecipientCandidate,
  type MailRecipientMode,
  type Space,
  type User,
} from '../types'

interface MailPoliciesPageProps {
  user: User
  currentSpace: Space | null
  onUserUpdated: (u: User) => void
}

const POLICY_META: Record<MailPolicyKind, { title: string; desc: string; icon: typeof BarChart3; tint: string }> = {
  weekly_summary: {
    title: '每周餐饮总结',
    desc: '汇总过去 7 天的饮食记录、常吃菜品、照片数量与下周菜谱预告。',
    icon: BarChart3,
    tint: 'bg-brand-100 text-brand-700',
  },
  plan_notice: {
    title: '菜谱通知',
    desc: '菜谱规划的起始日当天发送完整菜单与采买清单，提醒家人提前备菜。',
    icon: BellRing,
    tint: 'bg-emerald-100 text-emerald-700',
  },
}

const SPACE_LOG_KINDS: MailKind[] = ['weekly_summary', 'plan_notice', 'plan_share']

export function MailPoliciesPage({ user, currentSpace, onUserUpdated }: MailPoliciesPageProps) {
  const [policies, setPolicies] = useState<MailPolicy[]>([])
  const [candidates, setCandidates] = useState<MailRecipientCandidate[]>([])
  const [mailEnabled, setMailEnabled] = useState(true)
  const [timezone, setTimezone] = useState('')
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [logsKey, setLogsKey] = useState(0)

  const [email, setEmail] = useState(user.email || '')
  const [savingEmail, setSavingEmail] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3200)
  }

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.listMailPolicies()
      setPolicies(res.policies || [])
      setCandidates(res.candidates || [])
      setMailEnabled(res.mail_enabled)
      setTimezone(res.timezone)
      setCanEdit(res.can_edit)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载定时邮件策略失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load, currentSpace?.id])

  useEffect(() => setEmail(user.email || ''), [user.email])

  const withEmail = candidates.filter((c) => c.has_email && !c.disabled).length

  async function saveEmail(e: React.FormEvent) {
    e.preventDefault()
    setSavingEmail(true)
    setError('')
    try {
      const res = await api.updateMyEmail(email.trim())
      onUserUpdated(res.user)
      showToast(email.trim() ? '通知邮箱已保存' : '已清除通知邮箱')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存邮箱失败')
    } finally {
      setSavingEmail(false)
    }
  }

  const loadLogs = useCallback(
    (params: { kind?: string; status?: string; limit: number; offset: number }) => api.listMailLogs(params),
    []
  )

  if (loading) return <LoadingBlock />

  return (
    <div className="space-y-6">
      <PageHeader
        title="定时邮件"
        subtitle={`为「${currentSpace?.name || '当前空间'}」自动发送每周餐饮总结与菜谱通知${timezone ? ` · 时区 ${timezone}` : ''}`}
      />

      {toast && (
        <div className="fixed z-[60] left-1/2 -translate-x-1/2 top-4 lg:left-[calc(50%+8rem)]">
          <Callout tone="success">{toast}</Callout>
        </div>
      )}
      {!mailEnabled && (
        <Callout tone="info">
          管理员尚未启用邮件服务（SMTP），策略可以先配置好，邮件服务启用后才会实际发送。
        </Callout>
      )}
      {!canEdit && (
        <Callout tone="readonly">你在当前空间为旁观（只读）权限，可以查看策略与发送记录，但无法修改。</Callout>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {/* My notification email */}
      <section className="card p-5 md:p-6">
        <div className="flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex items-center gap-3 md:w-72 shrink-0">
            <span className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
              <AtSign className="w-5 h-5" />
            </span>
            <div>
              <div className="font-semibold text-stone-900 text-sm">我的通知邮箱</div>
              <div className="text-xs text-stone-500 mt-0.5">
                空间内 {withEmail}/{candidates.length} 位成员已填写邮箱
              </div>
            </div>
          </div>
          <form onSubmit={saveEmail} className="flex-1 flex gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="field h-10 flex-1"
            />
            <button
              type="submit"
              disabled={savingEmail || email.trim() === (user.email || '')}
              className="btn btn-primary h-10 shrink-0"
            >
              {savingEmail ? '保存中...' : '保存'}
            </button>
          </form>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {policies.map((p) => (
          <PolicyCard
            key={p.id}
            policy={p}
            candidates={candidates}
            canEdit={canEdit}
            timezone={timezone}
            onSaved={(next, msg) => {
              setPolicies((prev) => prev.map((x) => (x.id === next.id ? next : x)))
              if (msg) showToast(msg)
            }}
            onRan={async (msg) => {
              showToast(msg)
              setLogsKey((k) => k + 1)
              await load()
            }}
            onError={setError}
          />
        ))}
      </div>

      <MailLogTable title="邮件发送记录" kinds={SPACE_LOG_KINDS} load={loadLogs} refreshKey={logsKey} />
    </div>
  )
}

function Switch({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-brand-600' : 'bg-stone-300'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

function PolicyCard({
  policy,
  candidates,
  canEdit,
  timezone,
  onSaved,
  onRan,
  onError,
}: {
  policy: MailPolicy
  candidates: MailRecipientCandidate[]
  canEdit: boolean
  timezone: string
  onSaved: (p: MailPolicy, msg?: string) => void
  onRan: (msg: string) => Promise<void>
  onError: (msg: string) => void
}) {
  const meta = POLICY_META[policy.kind]
  const Icon = meta.icon
  const [weekday, setWeekday] = useState(policy.weekday)
  const [sendTime, setSendTime] = useState(policy.send_time)
  const [mode, setMode] = useState<MailRecipientMode>(policy.recipient_mode)
  const [selected, setSelected] = useState<number[]>(policy.recipient_user_ids)
  const [extra, setExtra] = useState(policy.extra_emails.join(', '))
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    setWeekday(policy.weekday)
    setSendTime(policy.send_time)
    setMode(policy.recipient_mode)
    setSelected(policy.recipient_user_ids)
    setExtra(policy.extra_emails.join(', '))
  }, [policy])

  const extraList = useMemo(
    () =>
      extra
        .split(/[,，;；\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [extra]
  )

  const dirty =
    weekday !== policy.weekday ||
    sendTime !== policy.send_time ||
    mode !== policy.recipient_mode ||
    [...selected].sort().join(',') !== [...policy.recipient_user_ids].sort().join(',') ||
    extraList.join(',') !== policy.extra_emails.join(',')

  const scheduleText =
    policy.kind === 'weekly_summary'
      ? `每${WEEKDAY_LABELS[policy.weekday]} ${policy.send_time}`
      : `规划起始日 ${policy.send_time}`

  const recipientCount =
    mode === 'all'
      ? candidates.filter((c) => c.has_email && !c.disabled).length
      : candidates.filter((c) => selected.includes(c.user_id) && c.has_email && !c.disabled).length +
        extraList.length

  async function toggle(enabled: boolean) {
    setSaving(true)
    try {
      const res = await api.updateMailPolicy(policy.id, { enabled })
      onSaved(res.policy, enabled ? `已开启「${meta.title}」` : `已关闭「${meta.title}」`)
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function save() {
    setSaving(true)
    onError('')
    try {
      const res = await api.updateMailPolicy(policy.id, {
        weekday,
        send_time: sendTime,
        recipient_mode: mode,
        recipient_user_ids: selected,
        extra_emails: extraList,
      })
      onSaved(res.policy, `「${meta.title}」设置已保存`)
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function runNow() {
    if (!window.confirm(`立即按当前已保存的收件人发送一次「${meta.title}」？`)) return
    setRunning(true)
    onError('')
    try {
      const res = await api.runMailPolicy(policy.id)
      const parts = [`成功 ${res.sent}`]
      if (res.failed) parts.push(`失败 ${res.failed}`)
      if (res.skipped) parts.push(`跳过 ${res.skipped}`)
      await onRan(`「${meta.title}」已执行：${parts.join('，')}`)
    } catch (err) {
      onError(err instanceof Error ? err.message : '发送失败')
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className={`card p-5 md:p-6 space-y-5 transition ${policy.enabled ? '' : 'opacity-95'}`}>
      <div className="flex items-start gap-3">
        <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${meta.tint}`}>
          <Icon className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-stone-900">{meta.title}</h2>
            <span
              className={`chip ${policy.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}
            >
              {policy.enabled ? '已开启' : '已关闭'}
            </span>
          </div>
          <p className="text-xs text-stone-500 mt-1 leading-relaxed">{meta.desc}</p>
        </div>
        <Switch checked={policy.enabled} disabled={!canEdit || saving} onChange={toggle} />
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-stone-50 border border-stone-200/70 px-3 py-2.5">
          <div className="text-stone-500 flex items-center gap-1">
            <CalendarClock className="w-3.5 h-3.5" /> 发送时间
          </div>
          <div className="text-stone-900 font-semibold text-sm mt-1">{scheduleText}</div>
          {policy.next_run_at && (
            <div className="text-stone-400 mt-0.5">下次 {formatDateTime(policy.next_run_at, timezone)}</div>
          )}
        </div>
        <div className="rounded-xl bg-stone-50 border border-stone-200/70 px-3 py-2.5">
          <div className="text-stone-500 flex items-center gap-1">
            <Mail className="w-3.5 h-3.5" /> 最近执行
          </div>
          {policy.last_run_at && policy.last_status ? (
            <>
              <div className="flex items-center gap-1.5 mt-1">
                <MailStatusChip status={policy.last_status} />
                <span className="text-stone-700 tabular-nums">{formatDateTime(policy.last_run_at, timezone)}</span>
              </div>
              {policy.last_error && (
                <div className="text-red-600 mt-0.5 line-clamp-2" title={policy.last_error}>
                  {policy.last_error}
                </div>
              )}
            </>
          ) : (
            <div className="text-stone-400 text-sm mt-1">尚未执行</div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="text-sm font-medium text-stone-700">发送时间</div>
        <div className="flex gap-2">
          {policy.kind === 'weekly_summary' ? (
            <select
              value={weekday}
              disabled={!canEdit}
              onChange={(e) => setWeekday(Number(e.target.value))}
              className="field h-10 w-28"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  每{WEEKDAY_LABELS[d]}
                </option>
              ))}
            </select>
          ) : (
            <span className="h-10 px-3 rounded-xl bg-stone-50 border border-stone-200/80 text-sm text-stone-600 flex items-center">
              规划起始日
            </span>
          )}
          <input
            type="time"
            value={sendTime}
            disabled={!canEdit}
            onChange={(e) => setSendTime(e.target.value)}
            className="field h-10 w-32"
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-stone-700 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-stone-400" /> 收件人
          </div>
          <span className="text-xs text-stone-500">将发送给 {recipientCount} 个邮箱</span>
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100">
          {(['all', 'selected'] as MailRecipientMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={!canEdit}
              onClick={() => setMode(m)}
              className={`h-8 rounded-lg text-sm font-medium transition cursor-pointer ${
                mode === m ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
              }`}
            >
              {m === 'all' ? '家庭组所有人' : '指定成员'}
            </button>
          ))}
        </div>

        {mode === 'selected' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {candidates.map((c) => {
                const on = selected.includes(c.user_id)
                const usable = c.has_email && !c.disabled
                return (
                  <button
                    key={c.user_id}
                    type="button"
                    disabled={!canEdit || !usable}
                    onClick={() =>
                      setSelected((prev) => (on ? prev.filter((x) => x !== c.user_id) : [...prev, c.user_id]))
                    }
                    title={usable ? c.email_masked : '该成员未填写通知邮箱'}
                    className={`h-9 pl-2 pr-3 rounded-full border text-sm inline-flex items-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed ${
                      on && usable
                        ? 'bg-brand-50 border-brand-300 text-brand-800'
                        : usable
                          ? 'bg-white border-stone-200 text-stone-700 hover:border-stone-300'
                          : 'bg-stone-50 border-stone-200 text-stone-400'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center ${
                        on && usable ? 'bg-brand-600 text-white' : 'bg-stone-200 text-stone-500'
                      }`}
                    >
                      {on && usable ? <Check className="w-3 h-3" /> : null}
                    </span>
                    {c.display_name || c.username}
                    <span className="text-[11px] text-stone-400">{usable ? c.email_masked : '未填邮箱'}</span>
                  </button>
                )
              })}
            </div>
            <input
              type="text"
              value={extra}
              disabled={!canEdit}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="额外邮箱（可选，多个用逗号分隔）"
              className="field h-10"
            />
          </div>
        )}
        {mode === 'all' && (
          <p className="text-xs text-stone-500">
            默认发送给当前空间内所有已填写通知邮箱的成员，新加入的家人填写邮箱后会自动收到。
          </p>
        )}
      </div>

      {canEdit && (
        <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100">
          <button type="button" disabled={running} onClick={runNow} className="btn btn-ghost btn-sm mt-3">
            <Send className="w-4 h-4" />
            {running ? '发送中...' : '立即发送一次'}
          </button>
          <button type="button" disabled={!dirty || saving} onClick={save} className="btn btn-primary btn-sm mt-3">
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      )}
    </section>
  )
}
