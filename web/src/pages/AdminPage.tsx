import { useEffect, useState } from 'react'
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Link2,
  Shield,
  Ticket,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { api } from '../api/client'
import type { InviteCode, SystemSettings, User, UserRole } from '../types'

interface AdminPageProps {
  currentUser: User
}

export function AdminPage({ currentUser }: AdminPageProps) {
  const [settings, setSettings] = useState<SystemSettings>({
    allow_registration: false,
    allow_invite_registration: true,
  })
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

  const [copiedId, setCopiedId] = useState<string>('')

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }

  async function loadAll() {
    setLoading(true)
    setError('')
    try {
      const [s, u, i] = await Promise.all([
        api.adminGetSettings(),
        api.adminListUsers(),
        api.adminListInvites(),
      ])
      setSettings(s)
      setUsers(u.users || [])
      setInvites(i.invites || [])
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
      <div>
        <h1 className="text-2xl font-bold text-stone-900 tracking-tight">系统管理</h1>
        <p className="text-sm text-stone-500 mt-0.5">控制注册开关、生成邀请注册链接或直接管理用户账号</p>
      </div>

      {toast && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {toast}
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* 1. Registration Policy */}
      <section className="bg-white rounded-2xl border border-stone-200/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-amber-600" />
            <h2 className="font-semibold text-stone-900">注册策略控制</h2>
          </div>
          <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-800">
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

      {/* 2. Invite Codes */}
      <section className="bg-white rounded-2xl border border-stone-200/80 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Ticket className="w-5 h-5 text-amber-600" />
          <h2 className="font-semibold text-stone-900">邀请注册管理</h2>
        </div>

        <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200/70">
          <input
            type="text"
            placeholder="备注（如：给家人用）"
            value={invNote}
            onChange={(e) => setInvNote(e.target.value)}
            className="sm:col-span-5 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-white"
          />
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <span className="text-xs text-stone-500 shrink-0">次数</span>
            <input
              type="number"
              min={0}
              value={invMaxUses}
              onChange={(e) => setInvMaxUses(Number(e.target.value))}
              title="0 表示不限次数"
              className="w-full px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-white"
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
              className="w-full px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-white"
            />
          </div>
          <button
            type="submit"
            className="sm:col-span-3 px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
          >
            生成邀请码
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
              return (
                <div
                  key={inv.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <code className="font-mono font-semibold text-sm text-stone-900 bg-stone-100 px-2 py-0.5 rounded">
                        {inv.code}
                      </code>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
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
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyText(`code-${inv.id}`, inv.code)}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                    >
                      {copiedId === `code-${inv.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      复制码
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(`url-${inv.id}`, inviteUrl)}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer"
                    >
                      {copiedId === `url-${inv.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                      复制链接
                    </button>
                    {active && (
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(inv)}
                        title="吊销"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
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
              )
            })}
          </div>
        )}
      </section>

      {/* 3. Direct User Creation & User List */}
      <section className="bg-white rounded-2xl border border-stone-200/80 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-amber-600" />
          <h2 className="font-semibold text-stone-900">用户管理（{users.length}）</h2>
        </div>

        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-12 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200/70">
          <input
            type="text"
            required
            placeholder="用户名 *"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-white"
          />
          <input
            type="text"
            placeholder="昵称（可选）"
            value={newDisplay}
            onChange={(e) => setNewDisplay(e.target.value)}
            className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-white"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="初始密码（≥6位）*"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-stone-300 bg-white"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            className="sm:col-span-2 px-2.5 py-2 text-sm rounded-lg border border-stone-300 bg-white"
          >
            <option value="user">普通用户</option>
            <option value="admin">管理员</option>
          </select>
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-sm font-medium bg-stone-900 text-white hover:bg-stone-800 cursor-pointer"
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
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-stone-900">{u.display_name || u.username}</span>
                    <span className="text-xs text-stone-400">@{u.username}</span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        u.role === 'admin'
                          ? 'bg-amber-100 text-amber-800'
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
                    {isSelf && <span className="text-[11px] text-emerald-700">（当前账号）</span>}
                  </div>
                  <div className="text-xs text-stone-400 mt-0.5">创建于 {u.created_at.slice(0, 10)}</div>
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
          checked ? 'bg-amber-600' : 'bg-stone-300'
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
