import { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Eye,
  Link2,
  LogOut,
  Pencil,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import {
  SPACE_KIND_LABELS,
  SPACE_ROLE_LABELS,
  type Space,
  type SpaceInvitation,
  type SpaceMember,
  type User,
  type UserSummary,
} from '../types'

interface SpaceManageModalProps {
  spaceId: number
  currentUser: User
  onClose: () => void
  onChanged: () => Promise<void>
}

export function SpaceManageModal({
  spaceId,
  currentUser,
  onClose,
  onChanged,
}: SpaceManageModalProps) {
  const [space, setSpace] = useState<Space | null>(null)
  const [members, setMembers] = useState<SpaceMember[]>([])
  const [invitations, setInvitations] = useState<SpaceInvitation[]>([])
  const [candidates, setCandidates] = useState<UserSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'members' | 'invite' | 'settings'>('members')

  // Settings form
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [savingSettings, setSavingSettings] = useState(false)

  // Invite form
  const [inviteMode, setInviteMode] = useState<'user' | 'link'>('user')
  const [inviteUsername, setInviteUsername] = useState('')
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor')
  const [linkMaxUses, setLinkMaxUses] = useState(1)
  const [linkDays, setLinkDays] = useState(7)
  const [inviting, setInviting] = useState(false)

  const [copiedId, setCopiedId] = useState('')
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [detail, cand] = await Promise.all([
        api.getSpace(spaceId),
        api.searchSpaceCandidates(''),
      ])
      setSpace(detail.space)
      setName(detail.space.name)
      setDescription(detail.space.description)
      setMembers(detail.members || [])
      setInvitations(detail.invitations || [])
      setCandidates(cand.users || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载空间详情失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [spaceId])

  const canManage =
    !!space &&
    (space.my_role === 'owner' || (space.kind === 'global' && currentUser.role === 'admin'))

  const memberIds = new Set(members.map((m) => m.user_id))
  const availableCandidates = candidates.filter((c) => !memberIds.has(c.id))

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault()
    if (!space) return
    setError('')
    setSavingSettings(true)
    try {
      await api.updateSpace(space.id, { name, description })
      await load()
      await onChanged()
      showToast('空间信息已更新')
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失败')
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleDeleteSpace() {
    if (!space) return
    if (
      !window.confirm(
        `确定彻底删除空间「${space.name}」吗？该空间内的所有菜品和菜谱规划也会一并删除。`
      )
    ) {
      return
    }
    setError('')
    try {
      await api.deleteSpace(space.id)
      await onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除空间失败')
    }
  }

  async function handleLeaveSpace() {
    if (!space) return
    if (!window.confirm(`确定退出空间「${space.name}」吗？`)) return
    setError('')
    try {
      await api.removeSpaceMember(space.id, currentUser.id)
      await onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出空间失败')
    }
  }

  async function handleToggleMemberRole(m: SpaceMember) {
    if (!space) return
    const nextRole = m.role === 'editor' ? 'viewer' : 'editor'
    setError('')
    try {
      await api.updateSpaceMember(space.id, m.user_id, nextRole)
      await load()
      showToast(`已将 ${m.display_name || m.username} 调整为「${SPACE_ROLE_LABELS[nextRole]}」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新权限失败')
    }
  }

  async function handleRemoveMember(m: SpaceMember) {
    if (!space) return
    if (!window.confirm(`确定将「${m.display_name || m.username}」移出空间吗？`)) return
    setError('')
    try {
      await api.removeSpaceMember(space.id, m.user_id)
      await load()
      await onChanged()
      showToast('已移出该成员')
    } catch (err) {
      setError(err instanceof Error ? err.message : '移出成员失败')
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!space) return
    setError('')
    setInviting(true)
    try {
      if (inviteMode === 'user') {
        await api.createSpaceInvitation(space.id, {
          type: 'user',
          username: inviteUsername,
          role: inviteRole,
        })
        setInviteUsername('')
        showToast('已发送空间邀请')
      } else {
        await api.createSpaceInvitation(space.id, {
          type: 'link',
          role: inviteRole,
          max_uses: linkMaxUses,
          expires_in_days: linkDays,
        })
        showToast('已生成空间邀请链接')
      }
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送邀请失败')
    } finally {
      setInviting(false)
    }
  }

  async function handleRevokeInvite(inv: SpaceInvitation) {
    if (!space) return
    await api.revokeSpaceInvitation(space.id, inv.id)
    await load()
    showToast('邀请已撤销')
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId(''), 1800)
    })
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-stone-900">{space?.name || '空间管理'}</h2>
                {space && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">
                    {SPACE_KIND_LABELS[space.kind]}
                  </span>
                )}
              </div>
              {space?.description && (
                <p className="text-xs text-stone-500 mt-0.5">{space.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Sub-tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 mt-3 rounded-xl bg-stone-100">
            <button
              type="button"
              onClick={() => setTab('members')}
              className={`py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === 'members' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
              }`}
            >
              <Users className="w-4 h-4" />
              成员 ({members.length})
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={() => setTab('invite')}
                className={`py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  tab === 'invite' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                邀请成员
              </button>
            ) : (
              <div />
            )}
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                tab === 'settings' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
              }`}
            >
              <Pencil className="w-4 h-4" />
              设置
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {toast && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
              {toast}
            </div>
          )}
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="text-center py-10 text-sm text-stone-400">正在加载...</div>
          ) : tab === 'members' ? (
            <div className="space-y-2.5">
              <p className="text-xs text-stone-500">
                「参与」成员可直接编辑空间内菜品和菜谱规划；「旁观」成员仅可浏览菜单与采买清单。
              </p>
              <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-2xl overflow-hidden">
                {members.map((m) => {
                  const isSelf = m.user_id === currentUser.id
                  const canEditThisMember =
                    canManage && !isSelf && (m.role !== 'owner' || space?.kind === 'global')
                  return (
                    <div
                      key={m.user_id}
                      className="px-4 py-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-stone-900">
                          {m.display_name || m.username}
                        </span>
                        <span className="text-xs text-stone-400">@{m.username}</span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                            m.role === 'owner'
                              ? 'bg-amber-100 text-amber-800'
                              : m.role === 'editor'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {m.role === 'viewer' && <Eye className="w-3 h-3" />}
                          {SPACE_ROLE_LABELS[m.role]}
                        </span>
                        {isSelf && <span className="text-[11px] text-stone-400">（我）</span>}
                      </div>

                      {canEditThisMember && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleMemberRole(m)}
                            className="h-9 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                          >
                            改为{m.role === 'editor' ? '旁观' : '参与'}
                          </button>
                          {space?.kind !== 'global' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(m)}
                              title="移出空间"
                              className="h-9 sm:h-8 px-2.5 rounded-xl sm:rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : tab === 'invite' && canManage ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-100">
                <button
                  type="button"
                  onClick={() => setInviteMode('user')}
                  className={`py-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                    inviteMode === 'user' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  站内邀请已有用户
                </button>
                <button
                  type="button"
                  onClick={() => setInviteMode('link')}
                  className={`py-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                    inviteMode === 'link' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  生成邀请码 / 链接
                </button>
              </div>

              <form
                onSubmit={handleCreateInvite}
                className="space-y-4 bg-stone-50/90 p-4 rounded-2xl border border-stone-200/80"
              >
                {/* Role Selection: 参与 vs 旁观 */}
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-2">邀请加入身份</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setInviteRole('editor')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        inviteRole === 'editor'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                          : 'bg-white border-stone-200 text-stone-600'
                      }`}
                    >
                      <div className="font-semibold text-sm">参与（协同编辑）</div>
                      <div className="text-[11px] opacity-80 mt-0.5">可直接修改空间菜品与菜单</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInviteRole('viewer')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        inviteRole === 'viewer'
                          ? 'bg-sky-50 border-sky-400 text-sky-900'
                          : 'bg-white border-stone-200 text-stone-600'
                      }`}
                    >
                      <div className="font-semibold text-sm">旁观（只读）</div>
                      <div className="text-[11px] opacity-80 mt-0.5">仅查看菜品、菜单与采买单</div>
                    </button>
                  </div>
                </div>

                {inviteMode === 'user' ? (
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-stone-600">选择或输入用户名</label>
                    {availableCandidates.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {availableCandidates.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setInviteUsername(c.username)}
                            className={`text-xs px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                              inviteUsername === c.username
                                ? 'bg-amber-600 text-white border-amber-600'
                                : 'bg-white text-stone-700 border-stone-200 hover:border-amber-400'
                            }`}
                          >
                            {c.display_name || c.username} (@{c.username})
                          </button>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      required
                      placeholder="输入对方用户名"
                      value={inviteUsername}
                      onChange={(e) => setInviteUsername(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white text-sm"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        可用次数（0=不限）
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={linkMaxUses}
                        onChange={(e) => setLinkMaxUses(Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl border border-stone-300 bg-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        有效天数（0=永久）
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={linkDays}
                        onChange={(e) => setLinkDays(Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl border border-stone-300 bg-white text-sm"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={inviting}
                  className="w-full h-11 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-sm disabled:opacity-50 cursor-pointer"
                >
                  {inviting
                    ? '处理中...'
                    : inviteMode === 'user'
                    ? '发送空间邀请'
                    : '生成空间邀请链接'}
                </button>
              </form>

              {/* Active Invitations */}
              {invitations.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-stone-500">已发出的邀请与链接</h4>
                  <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-2xl overflow-hidden">
                    {invitations.map((inv) => {
                      const isLink = !!inv.code
                      const shareUrl = `${window.location.origin}/?space_invite=${inv.code}`
                      return (
                        <div
                          key={inv.id}
                          className="px-3.5 py-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              {isLink ? (
                                <code className="font-mono font-semibold text-xs px-2 py-0.5 rounded bg-stone-100 text-stone-900">
                                  {inv.code}
                                </code>
                              ) : (
                                <span className="text-sm font-medium text-stone-900">
                                  邀请 {inv.invitee_name || inv.invitee_username}
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                  inv.role === 'editor'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {SPACE_ROLE_LABELS[inv.role]}
                              </span>
                              <span className="text-[11px] text-stone-400">
                                {inv.status === 'pending'
                                  ? '有效/待接受'
                                  : inv.status === 'accepted'
                                  ? '已接受'
                                  : '已失效'}
                              </span>
                            </div>
                            {isLink && (
                              <div className="text-[11px] text-stone-400">
                                已用 {inv.used_count} / {inv.max_uses === 0 ? '不限' : inv.max_uses} 次
                                {inv.expires_at ? ` · 截止 ${inv.expires_at.slice(0, 10)}` : ' · 永不过期'}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isLink && inv.code && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => copyText(`c-${inv.id}`, inv.code!)}
                                  className="h-8 px-2.5 rounded-lg text-xs bg-stone-100 text-stone-700 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {copiedId === `c-${inv.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  复制码
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyText(`u-${inv.id}`, shareUrl)}
                                  className="h-8 px-2.5 rounded-lg text-xs bg-amber-50 text-amber-800 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {copiedId === `u-${inv.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Link2 className="w-3.5 h-3.5" />
                                  )}
                                  复制链接
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv)}
                              title="撤销/删除"
                              className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {canManage ? (
                <form onSubmit={handleSaveSettings} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-1">空间名称</label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-1">空间简介（可选）</label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="例如：工作日一家三口晚饭菜单"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="w-full sm:w-auto h-11 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {savingSettings ? '保存中...' : '保存空间信息'}
                  </button>
                </form>
              ) : (
                <p className="text-sm text-stone-500">仅空间创建者可修改空间名称与简介。</p>
              )}

              {/* Danger Zone: Delete custom space OR leave shared space */}
              {space && !space.is_default && space.kind === 'custom' && canManage && (
                <div className="pt-4 border-t border-stone-200 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-red-700">删除该空间</div>
                    <p className="text-xs text-stone-500">删除后该空间内的菜品和菜单将不可恢复</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeleteSpace}
                    className="h-10 px-4 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 text-sm font-medium shrink-0 cursor-pointer"
                  >
                    删除空间
                  </button>
                </div>
              )}

              {space &&
                space.my_role !== 'owner' &&
                space.kind !== 'global' && (
                  <div className="pt-4 border-t border-stone-200 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-stone-800">退出该空间</div>
                      <p className="text-xs text-stone-500">退出后将不再看到该空间的菜品与菜单</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleLeaveSpace}
                      className="h-10 px-4 rounded-xl bg-stone-100 text-stone-700 hover:bg-red-50 hover:text-red-700 text-sm font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      退出空间
                    </button>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
