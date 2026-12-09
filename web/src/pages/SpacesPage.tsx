import { useState } from 'react'
import {
  Check,
  Eye,
  Home,
  MailOpen,
  Plus,
  Settings2,
  Ticket,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { SpaceManageModal } from '../components/SpaceManageModal'
import { Callout, Fab, PageHeader } from '../components/ui'
import {
  SPACE_KIND_LABELS,
  SPACE_ROLE_LABELS,
  type Space,
  type SpaceInvitation,
  type User,
} from '../types'

interface SpacesPageProps {
  currentUser: User
  spaces: Space[]
  currentSpaceId: number | null
  pendingInvitations: SpaceInvitation[]
  onSwitchSpace: (spaceId: number) => Promise<void>
  onRefreshSpaces: () => Promise<void>
  onEnterSpace: (spaceId: number) => Promise<void>
}

export function SpacesPage({
  currentUser,
  spaces,
  currentSpaceId,
  pendingInvitations,
  onSwitchSpace,
  onRefreshSpaces,
  onEnterSpace,
}: SpacesPageProps) {
  const [manageSpaceId, setManageSpaceId] = useState<number | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showJoin, setShowJoin] = useState(false)

  // Create form
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [creating, setCreating] = useState(false)

  // Join by code form
  const [joinCode, setJoinCode] = useState('')
  const [joining, setJoining] = useState(false)

  const [busyId, setBusyId] = useState<number | null>(null)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 2800)
  }

  async function handleCreateSpace(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setCreating(true)
    try {
      const res = await api.createSpace({
        name: newName,
        description: newDesc,
        switch: true,
      })
      setNewName('')
      setNewDesc('')
      setShowCreate(false)
      await onRefreshSpaces()
      showToast(`已创建并切换到「${res.space.name}」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建空间失败')
    } finally {
      setCreating(false)
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setJoining(true)
    try {
      const res = await api.joinSpaceByCode(joinCode)
      setJoinCode('')
      setShowJoin(false)
      await onRefreshSpaces()
      showToast(`已加入并切换到「${res.space.name}」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入空间失败')
    } finally {
      setJoining(false)
    }
  }

  async function handleAcceptInvite(inv: SpaceInvitation) {
    setBusyId(inv.id)
    setError('')
    try {
      const res = await api.acceptSpaceInvitation(inv.id)
      await onRefreshSpaces()
      showToast(`已加入「${res.space.name}」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '接受邀请失败')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeclineInvite(inv: SpaceInvitation) {
    setBusyId(inv.id)
    setError('')
    try {
      await api.declineSpaceInvitation(inv.id)
      await onRefreshSpaces()
      showToast('已拒绝邀请')
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setBusyId(null)
    }
  }

  const kindIcon = (kind: Space['kind']) => {
    if (kind === 'global') return <Home className="w-5 h-5" />
    if (kind === 'personal') return <UserIcon className="w-5 h-5" />
    return <Users className="w-5 h-5" />
  }
  const kindTint = (kind: Space['kind']) =>
    kind === 'global'
      ? 'bg-brand-100 text-brand-700'
      : kind === 'personal'
      ? 'bg-emerald-100 text-emerald-700'
      : 'bg-sky-100 text-sky-700'

  return (
    <div className="space-y-5 md:space-y-6">
      <PageHeader
        title="家庭空间"
        subtitle="邀请家人以「参与」或「旁观」身份共享菜品库与菜谱"
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setError('')
                setShowJoin(true)
              }}
              className="btn btn-secondary"
            >
              <Ticket className="w-4 h-4 text-brand-600" />
              邀请码加入
            </button>
            <button
              type="button"
              onClick={() => {
                setError('')
                setShowCreate(true)
              }}
              className="btn btn-primary"
            >
              <Plus className="w-4 h-4" />
              新建空间
            </button>
          </>
        }
      />

      {/* Mobile secondary action */}
      <button
        type="button"
        onClick={() => {
          setError('')
          setShowJoin(true)
        }}
        className="md:hidden btn btn-secondary w-full"
      >
        <Ticket className="w-4 h-4 text-brand-600" />
        使用邀请码加入空间
      </button>

      {toast && <Callout tone="success">{toast}</Callout>}
      {error && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/70 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Pending Direct Invitations */}
      {pendingInvitations.length > 0 && (
        <section className="card p-4 space-y-3 ring-1 ring-brand-200">
          <div className="flex items-center gap-2 text-stone-900 font-semibold text-sm">
            <MailOpen className="w-4 h-4 text-brand-600" />
            待处理邀请
            <span className="chip bg-red-500 text-white">{pendingInvitations.length}</span>
          </div>
          <div className="divide-y divide-stone-100">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-stone-900">
                    {inv.invited_by_name} 邀请你加入「{inv.space_name}」
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5">
                    身份：{SPACE_ROLE_LABELS[inv.role]}
                    {inv.role === 'editor' ? '（可修改菜品和菜单）' : '（仅查看菜单与采买清单）'}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={() => handleDeclineInvite(inv)}
                    className="btn btn-sm btn-secondary h-9"
                  >
                    拒绝
                  </button>
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={() => handleAcceptInvite(inv)}
                    className="btn btn-sm btn-primary h-9 shadow-none"
                  >
                    接受并进入
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Spaces Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
        {spaces.map((sp) => {
          const isCurrent = sp.id === currentSpaceId
          return (
            <div
              key={sp.id}
              className={`card p-4 md:p-5 flex flex-col justify-between gap-4 transition ${
                isCurrent ? 'ring-2 ring-brand-400/70 border-transparent' : ''
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${kindTint(
                      sp.kind
                    )}`}
                  >
                    {kindIcon(sp.kind)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-stone-900 text-base truncate">{sp.name}</h3>
                      {isCurrent && (
                        <span className="chip bg-brand-600 text-white shrink-0">
                          <Check className="w-3 h-3" /> 当前
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-500 mt-1 flex items-center gap-1">
                      {SPACE_KIND_LABELS[sp.kind]}
                      <span>·</span>
                      {sp.my_role === 'viewer' && <Eye className="w-3 h-3" />}
                      {SPACE_ROLE_LABELS[sp.my_role]}
                    </div>
                  </div>
                </div>

                {sp.description && (
                  <p className="text-sm text-stone-500 leading-relaxed">{sp.description}</p>
                )}

                <div className="grid grid-cols-3 rounded-xl bg-stone-50 divide-x divide-stone-200/70">
                  {[
                    { n: sp.member_count, l: '成员' },
                    { n: sp.dish_count, l: '菜品' },
                    { n: sp.plan_count, l: '规划' },
                  ].map((it) => (
                    <div key={it.l} className="py-2.5 text-center">
                      <div className="text-base font-bold text-stone-900 tabular-nums">{it.n}</div>
                      <div className="text-[11px] text-stone-400">{it.l}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setManageSpaceId(sp.id)} className="btn btn-secondary">
                  <Settings2 className="w-4 h-4" />
                  成员与设置
                </button>
                {isCurrent ? (
                  <button type="button" onClick={() => onEnterSpace(sp.id)} className="btn btn-soft">
                    进入菜谱规划
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSwitchSpace(sp.id)
                      showToast(`已切换到「${sp.name}」，下次进入将默认打开此空间`)
                    }}
                    className="btn bg-stone-900 hover:bg-stone-800 text-white"
                  >
                    切换至此空间
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <Fab
        icon={<Plus className="w-5 h-5" />}
        label="新建空间"
        onClick={() => {
          setError('')
          setShowCreate(true)
        }}
      />

      {/* Create Space Modal (Bottom Sheet on mobile) */}
      {showCreate && (
        <div
          onClick={() => setShowCreate(false)}
          className="overlay"
        >
          <form
            onSubmit={handleCreateSpace}
            onClick={(e) => e.stopPropagation()}
            className="sheet sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-stone-900">新建自定义空间</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-2 rounded-xl text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">空间名称 *</label>
              <input
                type="text"
                required
                maxLength={40}
                placeholder="例如：周末聚餐、减脂餐、爸妈家"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">简介（可选）</label>
              <textarea
                rows={2}
                placeholder="记录空间用途..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              />
            </div>
            <div className="grid grid-cols-3 sm:flex sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creating}
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 cursor-pointer"
              >
                {creating ? '创建中...' : '创建并切换进入'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Join By Code Modal (Bottom Sheet on mobile) */}
      {showJoin && (
        <div
          onClick={() => setShowJoin(false)}
          className="overlay"
        >
          <form
            onSubmit={handleJoinByCode}
            onClick={(e) => e.stopPropagation()}
            className="sheet sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-stone-900">通过邀请码加入空间</h3>
              <button
                type="button"
                onClick={() => setShowJoin(false)}
                className="p-2 rounded-xl text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">空间邀请码 *</label>
              <input
                type="text"
                required
                placeholder="例如：ABCD-EFGH"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono uppercase tracking-wider focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:border-brand-500"
              />
            </div>
            <div className="grid grid-cols-3 sm:flex sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowJoin(false)}
                className="h-11 sm:h-10 px-4 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={joining}
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 cursor-pointer"
              >
                {joining ? '加入中...' : '立即加入空间'}
              </button>
            </div>
          </form>
        </div>
      )}

      {manageSpaceId !== null && (
        <SpaceManageModal
          spaceId={manageSpaceId}
          currentUser={currentUser}
          onClose={() => setManageSpaceId(null)}
          onChanged={onRefreshSpaces}
        />
      )}
    </div>
  )
}
