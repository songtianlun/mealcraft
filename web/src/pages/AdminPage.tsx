import { useEffect, useState } from 'react'
import {
  Ban,
  Check,
  Copy,
  HardDrive,
  KeyRound,
  Link2,
  Mail,
  Send,
  Shield,
  Ticket,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { api } from '../api/client'
import { MailLogTable } from '../components/MailLogTable'
import { Callout, PageHeader } from '../components/ui'
import type {
  InviteCode,
  S3Config,
  SMTPConfig,
  SMTPEncryption,
  SystemSettings,
  User,
  UserRole,
} from '../types'

interface AdminPageProps {
  currentUser: User
}

const ADMIN_SECTIONS = [
  { id: 'admin-register', label: '注册策略' },
  { id: 'admin-smtp', label: '邮件服务' },
  { id: 'admin-s3', label: '对象存储' },
  { id: 'admin-invites', label: '邀请注册' },
  { id: 'admin-users', label: '用户管理' },
  { id: 'admin-mail-logs', label: '邮件审计' },
]

const ALL_MAIL_KINDS = ['weekly_summary', 'plan_notice', 'plan_share', 'invite', 'test'] as const
const loadAdminMailLogs = (params: { kind?: string; status?: string; limit: number; offset: number }) =>
  api.adminListMailLogs(params)

export function AdminPage({ currentUser }: AdminPageProps) {
  const [settings, setSettings] = useState<SystemSettings>({
    allow_registration: false,
    allow_invite_registration: true,
  })
  const [smtp, setSmtp] = useState<SMTPConfig>({
    enabled: false,
    host: '',
    port: 465,
    encryption: 'ssl',
    username: '',
    has_password: false,
    from_email: '',
    from_name: 'MealCraft',
    site_url: '',
  })
  const [smtpPassword, setSmtpPassword] = useState('')
  const [smtpSaving, setSmtpSaving] = useState(false)
  const [testEmailTo, setTestEmailTo] = useState('')
  const [testingSmtp, setTestingSmtp] = useState(false)

  const [s3, setS3] = useState<S3Config>({
    enabled: false,
    endpoint: '',
    region: 'auto',
    bucket: '',
    access_key: '',
    has_secret_key: false,
    key_prefix: 'mealcraft',
    cdn_url: '',
    path_style: true,
  })
  const [s3SecretKey, setS3SecretKey] = useState('')
  const [s3Saving, setS3Saving] = useState(false)
  const [testingS3, setTestingS3] = useState(false)

  const [users, setUsers] = useState<User[]>([])
  const [invites, setInvites] = useState<InviteCode[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // New user form
  const [newUsername, setNewUsername] = useState('')
  const [newDisplay, setNewDisplay] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newRole, setNewRole] = useState<UserRole>('user')

  // New invite form
  const [invNote, setInvNote] = useState('')
  const [invMaxUses, setInvMaxUses] = useState(1)
  const [invDays, setInvDays] = useState(7)

  // Direct email exclusive invite form
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteEmailNote, setInviteEmailNote] = useState('')
  const [inviteEmailDays, setInviteEmailDays] = useState(7)
  const [sendingInviteEmail, setSendingInviteEmail] = useState(false)

  // Send existing invite row via email
  const [emailingInviteId, setEmailingInviteId] = useState<number | null>(null)
  const [rowInviteEmail, setRowInviteEmail] = useState('')
  const [sendingRowInvite, setSendingRowInvite] = useState(false)

  const [copiedId, setCopiedId] = useState<string>('')

  const smtpReady = smtp.enabled && smtp.host.trim() !== '' && smtp.port > 0
  const s3Ready =
    s3.enabled &&
    s3.endpoint.trim() !== '' &&
    s3.bucket.trim() !== '' &&
    s3.access_key.trim() !== '' &&
    (s3.has_secret_key || s3SecretKey.trim() !== '')

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 3200)
  }

  async function loadAll() {
    setLoading(true)
    setError('')
    try {
      const [s, u, i, m, obj] = await Promise.all([
        api.adminGetSettings(),
        api.adminListUsers(),
        api.adminListInvites(),
        api.adminGetSMTP(),
        api.adminGetS3(),
      ])
      setSettings(s)
      setUsers(u.users || [])
      setInvites(i.invites || [])
      if (m.smtp) setSmtp(m.smtp)
      if (obj.s3) setS3(obj.s3)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载管理数据失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function updateSettings(patch: Partial<SystemSettings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    try {
      const saved = await api.adminUpdateSettings(next)
      setSettings(saved)
      showToast('注册策略已更新')
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存设置失败')
      void loadAll()
    }
  }

  function handleEncryptionChange(nextEnc: SMTPEncryption) {
    setSmtp((prev) => {
      const standardPorts = [465, 587, 25]
      let nextPort = prev.port
      if (standardPorts.includes(prev.port)) {
        nextPort = nextEnc === 'ssl' ? 465 : nextEnc === 'starttls' ? 587 : 25
      }
      return { ...prev, encryption: nextEnc, port: nextPort }
    })
  }

  async function handleSaveSMTP(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSmtpSaving(true)
    try {
      const res = await api.adminUpdateSMTP({
        enabled: smtp.enabled,
        host: smtp.host,
        port: Number(smtp.port) || 465,
        encryption: smtp.encryption,
        username: smtp.username,
        password: smtpPassword,
        from_email: smtp.from_email,
        from_name: smtp.from_name,
        site_url: smtp.site_url,
      })
      setSmtp(res.smtp)
      setSmtpPassword('')
      showToast('SMTP 邮件配置已保存')
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存 SMTP 配置失败')
    } finally {
      setSmtpSaving(false)
    }
  }

  async function handleTestSMTP() {
    if (!testEmailTo.trim()) {
      setError('请先填写测试收件人邮箱')
      return
    }
    setError('')
    setTestingSmtp(true)
    try {
      const res = await api.adminTestSMTP({
        to: testEmailTo.trim(),
        smtp: {
          enabled: true,
          host: smtp.host,
          port: Number(smtp.port) || 465,
          encryption: smtp.encryption,
          username: smtp.username,
          password: smtpPassword,
          from_email: smtp.from_email,
          from_name: smtp.from_name,
          site_url: smtp.site_url,
        },
      })
      showToast(`测试邮件已发送至 ${res.to}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送测试邮件失败')
    } finally {
      setTestingSmtp(false)
    }
  }

  async function handleSaveS3(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setS3Saving(true)
    try {
      const res = await api.adminUpdateS3({
        enabled: s3.enabled,
        endpoint: s3.endpoint,
        region: s3.region,
        bucket: s3.bucket,
        access_key: s3.access_key,
        secret_key: s3SecretKey,
        key_prefix: s3.key_prefix,
        cdn_url: s3.cdn_url,
        path_style: s3.path_style,
      })
      setS3(res.s3)
      setS3SecretKey('')
      showToast('S3 对象存储配置已保存')
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存 S3 配置失败')
    } finally {
      setS3Saving(false)
    }
  }

  async function handleTestS3() {
    setError('')
    setTestingS3(true)
    try {
      await api.adminTestS3({
        s3: {
          enabled: true,
          endpoint: s3.endpoint,
          region: s3.region,
          bucket: s3.bucket,
          access_key: s3.access_key,
          secret_key: s3SecretKey,
          key_prefix: s3.key_prefix,
          cdn_url: s3.cdn_url,
          path_style: s3.path_style,
        },
      })
      showToast('S3 连通性与写入测试成功！')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'S3 连通性测试失败')
    } finally {
      setTestingS3(false)
    }
  }

  async function handleSendExclusiveInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!inviteEmail.trim()) return
    setError('')
    setSendingInviteEmail(true)
    try {
      const res = await api.adminSendInviteEmail({
        email: inviteEmail.trim(),
        note: inviteEmailNote.trim(),
        expires_in_days: Number(inviteEmailDays) || 7,
      })
      setInviteEmail('')
      setInviteEmailNote('')
      showToast(`已向 ${res.email} 发送专属注册邀请（邀请码 ${res.invite.code}）`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送邀请邮件失败')
    } finally {
      setSendingInviteEmail(false)
    }
  }

  async function handleSendExistingInviteEmail(inviteId: number) {
    if (!rowInviteEmail.trim()) {
      setError('请输入收件人邮箱')
      return
    }
    setError('')
    setSendingRowInvite(true)
    try {
      const res = await api.adminSendInviteEmail({
        email: rowInviteEmail.trim(),
        invite_id: inviteId,
      })
      setEmailingInviteId(null)
      setRowInviteEmail('')
      showToast(`邀请邮件已发送至 ${res.email}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送邀请邮件失败')
    } finally {
      setSendingRowInvite(false)
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await api.adminCreateUser({
        username: newUsername,
        display_name: newDisplay || newUsername,
        password: newPassword,
        role: newRole,
      })
      setNewUsername('')
      setNewDisplay('')
      setNewPassword('')
      setNewRole('user')
      showToast('用户已添加')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建用户失败')
    }
  }

  async function handleToggleRole(u: User) {
    setError('')
    const nextRole: UserRole = u.role === 'admin' ? 'user' : 'admin'
    try {
      await api.adminUpdateUser(u.id, { role: nextRole })
      showToast(`已将 ${u.username} 调整为${nextRole === 'admin' ? '管理员' : '普通用户'}`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新角色失败')
    }
  }

  async function handleToggleDisabled(u: User) {
    setError('')
    try {
      await api.adminUpdateUser(u.id, { disabled: !u.disabled })
      showToast(u.disabled ? `已启用 ${u.username}` : `已停用 ${u.username}`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新状态失败')
    }
  }

  async function handleResetPassword(u: User) {
    const pwd = window.prompt(`为用户「${u.username}」设置新密码（至少 6 位）：`)
    if (!pwd) return
    setError('')
    try {
      await api.adminUpdateUser(u.id, { password: pwd })
      showToast(`已重置 ${u.username} 的密码`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败')
    }
  }

  async function handleSetEmail(u: User) {
    const next = window.prompt(`设置「${u.username}」的通知邮箱（留空则清除）：`, u.email || '')
    if (next === null) return
    setError('')
    try {
      await api.adminUpdateUser(u.id, { email: next.trim() })
      showToast(next.trim() ? `已更新 ${u.username} 的通知邮箱` : `已清除 ${u.username} 的通知邮箱`)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '设置邮箱失败')
    }
  }

  async function handleDeleteUser(u: User) {
    if (!window.confirm(`确定彻底删除用户「${u.username}」及其所有菜谱数据吗？`)) return
    setError('')
    try {
      await api.adminDeleteUser(u.id)
      showToast('用户已删除')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除用户失败')
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await api.adminCreateInvite({
        note: invNote,
        max_uses: Number(invMaxUses) || 0,
        expires_in_days: Number(invDays) || 0,
      })
      setInvNote('')
      showToast('已生成新的邀请码')
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成邀请码失败')
    }
  }

  async function handleRevokeInvite(inv: InviteCode) {
    await api.adminRevokeInvite(inv.id)
    showToast('邀请码已吊销')
    await loadAll()
  }

  async function handleDeleteInvite(inv: InviteCode) {
    await api.adminDeleteInvite(inv.id)
    showToast('邀请码已删除')
    await loadAll()
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId(''), 1800)
    })
  }

  const modeSummary = settings.allow_registration
    ? '当前模式：允许公开自由注册'
    : settings.allow_invite_registration
    ? '当前模式：仅允许凭邀请码注册'
    : '当前模式：已关闭自助注册（仅管理员直接添加用户）'

  if (loading) {
    return <div className="text-center py-16 text-stone-400 text-sm">正在加载系统管理...</div>
  }

  return (
    <div className="space-y-6">
      <PageHeader title="系统管理" subtitle="注册策略、邮件与存储服务、邀请码及用户账号" />

      <nav className="sticky top-14 lg:top-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 py-2.5 bg-canvas/85 backdrop-blur-xl">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {ADMIN_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => document.getElementById(sec.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="h-8 px-3.5 rounded-full text-[13px] font-medium shrink-0 bg-surface text-stone-600 border border-stone-200/80 hover:border-stone-300 hover:text-stone-900 transition cursor-pointer"
            >
              {sec.label}
            </button>
          ))}
        </div>
      </nav>

      {toast && (
        <div className="fixed z-[60] left-1/2 -translate-x-1/2 top-4 lg:left-[calc(50%+8rem)]">
          <Callout tone="success">{toast}</Callout>
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* 1. Registration Policy */}
      <section id="admin-register" className="card p-5 md:p-6 space-y-4 scroll-mt-32 lg:scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-brand-600" />
            <h2 className="font-semibold text-stone-900">注册策略控制</h2>
          </div>
          <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-brand-50 text-brand-800">
            {modeSummary}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ToggleCard
            title="允许公开自由注册"
            description="开启后任何访问者都可以直接注册账号，无需邀请码。"
            checked={settings.allow_registration}
            onChange={(v) => updateSettings({ allow_registration: v })}
          />
          <ToggleCard
            title="允许邀请码注册"
            description="关闭公开注册时，持有有效邀请码/邀请链接的用户仍可注册。"
            checked={settings.allow_invite_registration}
            onChange={(v) => updateSettings({ allow_invite_registration: v })}
          />
        </div>
      </section>

      {/* 2. SMTP Mail Configuration */}
      <section id="admin-smtp" className="card p-5 md:p-6 space-y-4 scroll-mt-32 lg:scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-brand-600" />
            <h2 className="font-semibold text-stone-900">邮件服务（SMTP）配置</h2>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                smtpReady ? 'bg-amber-50 text-amber-700' : 'bg-stone-100 text-stone-500'
              }`}
            >
              {smtpReady ? '已启用发信' : '未启用'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={smtp.enabled}
              onClick={() => setSmtp((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                smtp.enabled ? 'bg-primary' : 'bg-stone-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  smtp.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <p className="text-xs text-stone-500">
          配置 SMTP 后，可直接向指定邮箱发送专属注册邀请，也支持将每周菜谱与采买清单直接分享到邮箱。
        </p>

        <form onSubmit={handleSaveSMTP} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                SMTP 服务器地址 *
              </label>
              <input
                type="text"
                placeholder="例如：smtp.qq.com / smtp.exmail.qq.com"
                value={smtp.host}
                onChange={(e) => setSmtp((prev) => ({ ...prev, host: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-stone-600 mb-1">加密方式</label>
              <select
                value={smtp.encryption}
                onChange={(e) => handleEncryptionChange(e.target.value as SMTPEncryption)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              >
                <option value="ssl">SSL / TLS（常用 465）</option>
                <option value="starttls">STARTTLS（常用 587）</option>
                <option value="none">不加密（25）</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600 mb-1">端口 *</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={smtp.port}
                onChange={(e) => setSmtp((prev) => ({ ...prev, port: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600 mb-1">发件人名称</label>
              <input
                type="text"
                placeholder="MealCraft"
                value={smtp.from_name}
                onChange={(e) => setSmtp((prev) => ({ ...prev, from_name: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">SMTP 账号</label>
              <input
                type="text"
                autoComplete="off"
                placeholder="登录用户名或发信邮箱"
                value={smtp.username}
                onChange={(e) => setSmtp((prev) => ({ ...prev, username: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                SMTP 密码 / 授权码
              </label>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={smtp.has_password ? '已保存密码，留空保持不变' : '请输入密码或邮箱授权码'}
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">发件人邮箱 *</label>
              <input
                type="email"
                placeholder="例如：noreply@frytea.com"
                value={smtp.from_email}
                onChange={(e) => setSmtp((prev) => ({ ...prev, from_email: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="sm:col-span-12">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                站点访问地址（可选，用于生成邮件中的邀请与菜谱链接）
              </label>
              <input
                type="url"
                placeholder={`默认自动使用当前地址（${window.location.origin}）`}
                value={smtp.site_url}
                onChange={(e) => setSmtp((prev) => ({ ...prev, site_url: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-stone-100">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <input
                type="email"
                placeholder="输入测试收件邮箱..."
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-stone-50/70 focus:bg-surface focus:outline-none focus:border-brand-500"
              />
              <button
                type="button"
                disabled={testingSmtp}
                onClick={() => void handleTestSMTP()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {testingSmtp ? '发送中...' : '测试发信'}
              </button>
            </div>

            <button
              type="submit"
              disabled={smtpSaving}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-50 shadow-xs cursor-pointer shrink-0"
            >
              {smtpSaving ? '保存中...' : '保存 SMTP 配置'}
            </button>
          </div>
        </form>
      </section>

      {/* 2.5 S3 Object Storage & Attachment Uploads */}
      <section id="admin-s3" className="card p-5 md:p-6 space-y-4 scroll-mt-32 lg:scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-brand-600" />
            <h2 className="font-semibold text-stone-900">对象存储（S3）与附件上传</h2>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                s3Ready ? 'bg-amber-50 text-amber-700' : 'bg-stone-100 text-stone-500'
              }`}
            >
              {s3Ready ? '已开启附件上传' : '未开启上传'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={s3.enabled}
              onClick={() => setS3((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                s3.enabled ? 'bg-primary' : 'bg-stone-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  s3.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <p className="text-xs text-stone-500 leading-relaxed">
          兼容 Cloudflare R2、阿里云 OSS、腾讯云 COS、MinIO 与 AWS S3。配置并开启附件上传后，可为菜品上传配图，并在每日餐饮记录中附带实拍照片。
        </p>

        <form onSubmit={handleSaveS3} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                S3 Endpoint 地址 *
              </label>
              <input
                type="url"
                placeholder="例如：https://<account>.r2.cloudflarestorage.com"
                value={s3.endpoint}
                onChange={(e) => setS3((prev) => ({ ...prev, endpoint: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                存储桶（Bucket）*
              </label>
              <input
                type="text"
                placeholder="例如：mealcraft-media"
                value={s3.bucket}
                onChange={(e) => setS3((prev) => ({ ...prev, bucket: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                区域（Region）
              </label>
              <input
                type="text"
                placeholder="auto / ap-guangzhou"
                value={s3.region}
                onChange={(e) => setS3((prev) => ({ ...prev, region: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Access Key ID *
              </label>
              <input
                type="text"
                autoComplete="off"
                placeholder="S3 Access Key"
                value={s3.access_key}
                onChange={(e) => setS3((prev) => ({ ...prev, access_key: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Secret Access Key *
              </label>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={s3.has_secret_key ? '已保存密钥，留空保持不变' : '请输入 Secret Key'}
                value={s3SecretKey}
                onChange={(e) => setS3SecretKey(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                目录前缀（可选）
              </label>
              <input
                type="text"
                placeholder="mealcraft"
                value={s3.key_prefix}
                onChange={(e) => setS3((prev) => ({ ...prev, key_prefix: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="sm:col-span-8">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                CDN 公开访问域名（推荐配置，用于拼接图片外链）
              </label>
              <input
                type="url"
                placeholder="例如：https://cdn.frytea.com（留空则使用 S3 原始地址）"
                value={s3.cdn_url}
                onChange={(e) => setS3((prev) => ({ ...prev, cdn_url: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface focus:outline-none focus:border-brand-500"
              />
            </div>
            <div className="sm:col-span-4 flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-stone-600 cursor-pointer select-none bg-stone-50 border border-stone-200/80 rounded-lg px-3 py-2 w-full">
                <input
                  type="checkbox"
                  checked={s3.path_style}
                  onChange={(e) => setS3((prev) => ({ ...prev, path_style: e.target.checked }))}
                  className="accent-brand-600 w-3.5 h-3.5 rounded"
                />
                <span>Path-Style（R2/MinIO 开启；OSS/COS 关闭）</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100">
            <button
              type="button"
              disabled={testingS3}
              onClick={() => void handleTestS3()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 disabled:opacity-50 cursor-pointer"
            >
              <HardDrive className="w-3.5 h-3.5" />
              {testingS3 ? '测试中...' : '测试 S3 连接与写入'}
            </button>

            <button
              type="submit"
              disabled={s3Saving}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-50 shadow-xs cursor-pointer"
            >
              {s3Saving ? '保存中...' : '保存 S3 配置'}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Invite Codes & Exclusive Email Invitations */}
      <section id="admin-invites" className="card p-5 md:p-6 space-y-4 scroll-mt-32 lg:scroll-mt-20">
        <div className="flex items-center gap-2">
          <Ticket className="w-5 h-5 text-brand-600" />
          <h2 className="font-semibold text-stone-900">邀请注册管理</h2>
        </div>

        {/* Direct Exclusive Email Invite */}
        <form
          onSubmit={handleSendExclusiveInvite}
          className="bg-brand-50/60 p-3.5 rounded-xl border border-brand-200/80 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-brand-950">
              <Mail className="w-4 h-4 text-brand-600" />
              向指定邮箱发送专属邀请注册
            </div>
            <span className="text-[11px] text-brand-800/80">
              {smtpReady
                ? '自动生成限用 1 次的专属邀请码并直发邮件'
                : '请先在上方配置并启用 SMTP 邮件服务'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="email"
              required
              disabled={!smtpReady || sendingInviteEmail}
              placeholder="收件人邮箱 *（如：family@example.com）"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="sm:col-span-5 px-3 py-2 text-sm rounded-lg border border-brand-300/80 bg-surface disabled:bg-stone-100 disabled:text-stone-400"
            />
            <input
              type="text"
              disabled={!smtpReady || sendingInviteEmail}
              placeholder="备注（可选，如：给爸爸用）"
              value={inviteEmailNote}
              onChange={(e) => setInviteEmailNote(e.target.value)}
              className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-brand-300/80 bg-surface disabled:bg-stone-100 disabled:text-stone-400"
            />
            <div className="sm:col-span-2 flex items-center gap-1.5">
              <span className="text-xs text-stone-500 shrink-0">有效天</span>
              <input
                type="number"
                min={1}
                disabled={!smtpReady || sendingInviteEmail}
                value={inviteEmailDays}
                onChange={(e) => setInviteEmailDays(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-sm rounded-lg border border-brand-300/80 bg-surface disabled:bg-stone-100 disabled:text-stone-400"
              />
            </div>
            <button
              type="submit"
              disabled={!smtpReady || sendingInviteEmail}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-45 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingInviteEmail ? '发送中...' : '发送邀请'}
            </button>
          </div>
        </form>

        {/* Manual Invite Code Generator */}
        <form
          onSubmit={handleCreateInvite}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200/70"
        >
          <input
            type="text"
            placeholder="备注（如：给家人用）"
            value={invNote}
            onChange={(e) => setInvNote(e.target.value)}
            className="sm:col-span-5 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
          />
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <span className="text-xs text-stone-500 shrink-0">次数</span>
            <input
              type="number"
              min={0}
              value={invMaxUses}
              onChange={(e) => setInvMaxUses(Number(e.target.value))}
              title="0 表示不限次数"
              className="w-full px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <span className="text-xs text-stone-500 shrink-0">有效天</span>
            <input
              type="number"
              min={0}
              value={invDays}
              onChange={(e) => setInvDays(Number(e.target.value))}
              title="0 表示永不过期"
              className="w-full px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
            />
          </div>
          <button
            type="submit"
            className="sm:col-span-3 px-4 py-2 rounded-lg text-sm font-medium bg-ink text-on-ink hover:bg-ink/85 cursor-pointer"
          >
            仅生成邀请码
          </button>
        </form>

        {invites.length === 0 ? (
          <p className="text-xs text-stone-400 text-center py-4">暂无邀请码，点击上方按钮即可生成</p>
        ) : (
          <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-xl overflow-hidden">
            {invites.map((inv) => {
              const expired = inv.expires_at ? new Date(inv.expires_at) < new Date() : false
              const exhausted = inv.max_uses > 0 && inv.used_count >= inv.max_uses
              const active = !inv.revoked && !expired && !exhausted
              const inviteUrl = `${window.location.origin}/?invite=${inv.code}`
              const isEmailingThis = emailingInviteId === inv.id
              return (
                <div key={inv.id} className="px-4 py-3 bg-surface space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono font-semibold text-sm text-stone-900 bg-stone-100 px-2 py-0.5 rounded">
                          {inv.code}
                        </code>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            active ? 'bg-amber-100 text-amber-800' : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {inv.revoked ? '已吊销' : expired ? '已过期' : exhausted ? '已用完' : '有效'}
                        </span>
                        {inv.note && <span className="text-xs text-stone-500">{inv.note}</span>}
                      </div>
                      <div className="text-xs text-stone-400">
                        已用 {inv.used_count} / {inv.max_uses === 0 ? '不限' : inv.max_uses} 次 ·{' '}
                        {inv.expires_at ? `过期时间 ${inv.expires_at.slice(0, 10)}` : '永不过期'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyText(`code-${inv.id}`, inv.code)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                      >
                        {copiedId === `code-${inv.id}` ? (
                          <Check className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        复制码
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(`url-${inv.id}`, inviteUrl)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-800 cursor-pointer"
                      >
                        {copiedId === `url-${inv.id}` ? (
                          <Check className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        复制链接
                      </button>
                      {active && smtpReady && (
                        <button
                          type="button"
                          onClick={() => {
                            setEmailingInviteId(isEmailingThis ? null : inv.id)
                            setRowInviteEmail('')
                          }}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          发邮件
                        </button>
                      )}
                      {active && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv)}
                          title="吊销"
                          className="p-1.5 rounded-lg text-stone-400 hover:text-brand-700 hover:bg-brand-50 cursor-pointer"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteInvite(inv)}
                        title="删除"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isEmailingThis && (
                    <div className="flex items-center gap-2 pt-2 border-t border-stone-100">
                      <input
                        type="email"
                        autoFocus
                        placeholder="输入收件人邮箱..."
                        value={rowInviteEmail}
                        onChange={(e) => setRowInviteEmail(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleSendExistingInviteEmail(inv.id)
                          }
                        }}
                        className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-sky-300 bg-surface focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        disabled={sendingRowInvite}
                        onClick={() => void handleSendExistingInviteEmail(inv.id)}
                        className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {sendingRowInvite ? '发送中...' : '发送'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmailingInviteId(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-stone-100 text-stone-600 text-xs hover:bg-stone-200 cursor-pointer shrink-0"
                      >
                        取消
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 4. Direct User Creation & User List */}
      <section id="admin-users" className="card p-5 md:p-6 space-y-4 scroll-mt-32 lg:scroll-mt-20">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-brand-600" />
          <h2 className="font-semibold text-stone-900">用户管理（{users.length}）</h2>
        </div>

        <form
          onSubmit={handleCreateUser}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200/70"
        >
          <input
            type="text"
            required
            placeholder="用户名 *"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
          />
          <input
            type="text"
            placeholder="昵称（可选）"
            value={newDisplay}
            onChange={(e) => setNewDisplay(e.target.value)}
            className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="初始密码（≥6位）*"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="sm:col-span-2 px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-surface"
          >
            <option value="user">普通用户</option>
            <option value="admin">管理员</option>
          </select>
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-sm font-medium bg-ink text-on-ink hover:bg-ink/85 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> 添加用户
          </button>
        </form>

        <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-xl overflow-hidden">
          {users.map((u) => {
            const isSelf = u.id === currentUser.id
            return (
              <div
                key={u.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-surface"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-stone-900">
                      {u.display_name || u.username}
                    </span>
                    <span className="text-xs text-stone-400">@{u.username}</span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        u.role === 'admin'
                          ? 'bg-brand-100 text-brand-800'
                          : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {u.role === 'admin' ? '管理员' : '成员'}
                    </span>
                    {u.disabled && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                        已停用
                      </span>
                    )}
                    {isSelf && <span className="text-[11px] text-amber-700">（当前账号）</span>}
                  </div>
                  <div className="text-xs text-stone-400 mt-0.5">
                    创建于 {u.created_at.slice(0, 10)} · {u.email ? u.email : '未设置通知邮箱'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleRole(u)}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                  >
                    {u.role === 'admin' ? '设为普通用户' : '设为管理员'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResetPassword(u)}
                    className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> 重置密码
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetEmail(u)}
                    className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" /> 邮箱
                  </button>
                  {!isSelf && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleDisabled(u)}
                        className="text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                      >
                        {u.disabled ? '启用' : '停用'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Mail audit log */}
      <div id="admin-mail-logs" className="scroll-mt-32 lg:scroll-mt-20">
        <MailLogTable
          title="邮件发送审计"
          showSpace
          kinds={[...ALL_MAIL_KINDS]}
          load={loadAdminMailLogs}
        />
      </div>
    </div>
  )
}

function ToggleCard({
  title,
  description,
  checked,
  onChange,
}: {
  title: string
  description: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-stone-200/80 bg-stone-50/50">
      <div>
        <div className="font-medium text-sm text-stone-900">{title}</div>
        <p className="text-xs text-stone-500 mt-1 leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
          checked ? 'bg-primary' : 'bg-stone-300'
        }`}
      >
        <div
          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}
