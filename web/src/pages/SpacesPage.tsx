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
    if (kind === 'global') return <Home className="w-5 h-5 text-amber-600" />
    if (kind === 'personal') return <UserIcon className="w-5 h-5 text-emerald-600" />
    return <Users className="w-5 h-5 text-sky-600" />
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-stone-900 tracking-tight">家庭与空间管理</h1>
          <p className="text-xs md:text-sm text-stone-500 mt-0.5">
            全局共享家庭空间、个人默认空间及更多自定义空间；可邀请家人以「参与」或「旁观」身份协同规划
          </p>
        </div>

        {/* Desktop Actions */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setError('')
              setShowJoin(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 cursor-pointer"
          >
            <Ticket className="w-4 h-4 text-amber-600" />
            邀请码加入
          </button>
          <button
            type="button"
            onClick={() => {
              setError('')
              setShowCreate(true)
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新建空间
          </button>
        </div>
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

      {/* Pending Direct Invitations */}
      {pendingInvitations.length > 0 && (
        <section className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
            <MailOpen className="w-4 h-4 text-amber-600" />
            待处理空间邀请（{pendingInvitations.length}）
          </div>
          <div className="space-y-2">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="bg-white rounded-xl border border-amber-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-stone-900">
                    {inv.invited_by_name} 邀请你加入「{inv.space_name}」
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5">
                    权限身份：
                    <span className="font-semibold text-amber-800">
                      {SPACE_ROLE_LABELS[inv.role]}
                      {inv.role === 'editor' ? '（可直接修改菜品和菜单）' : '（仅查看菜单与采买清单）'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={() => handleDeclineInvite(inv)}
                    className="h-10 sm:h-9 px-3.5 rounded-xl sm:rounded-lg text-xs font-medium bg-stone-100 text-stone-600 hover:bg-stone-200 cursor-pointer"
                  >
                    拒绝
                  </button>
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={() => handleAcceptInvite(inv)}
                    className="h-10 sm:h-9 px-4 rounded-xl sm:rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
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
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
        {spaces.map((sp) => {
          const isCurrent = sp.id === currentSpaceId
          return (
            <div
              key={sp.id}
              className={`bg-white rounded-2xl border p-4 md:p-5 flex flex-col justify-between gap-4 transition ${
                isCurrent
                  ? 'border-amber-400 ring-2 ring-amber-200/60 shadow-sm'
                  : 'border-stone-200/80 hover:border-stone-300'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-stone-100 flex items-center justify-center shrink-0">
                      {kindIcon(sp.kind)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-stone-900 text-base truncate">{sp.name}</h3>
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            <Check className="w-3 h-3" /> 当前空间
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-100 text-stone-600">
                          {SPACE_KIND_LABELS[sp.kind]}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-md inline-flex items-center gap-1 ${
                            sp.my_role === 'owner'
                              ? 'bg-amber-50 text-amber-800'
                              : sp.my_role === 'editor'
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-sky-50 text-sky-800'
                          }`}
                        >
                          {sp.my_role === 'viewer' && <Eye className="w-3 h-3" />}
                          {SPACE_ROLE_LABELS[sp.my_role]}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {sp.description && (
                  <p className="text-xs text-stone-500 leading-relaxed">{sp.description}</p>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="rounded-xl bg-stone-50 px-3 py-2 text-center">
                    <div className="text-sm font-bold text-stone-900">{sp.member_count}</div>
                    <div className="text-[11px] text-stone-500">成员</div>
                  </div>
                  <div className="rounded-xl bg-stone-50 px-3 py-2 text-center">
                    <div className="text-sm font-bold text-stone-900">{sp.dish_count}</div>
                    <div className="text-[11px] text-stone-500">菜品</div>
                  </div>
                  <div className="rounded-xl bg-stone-50 px-3 py-2 text-center">
                    <div className="text-sm font-bold text-stone-900">{sp.plan_count}</div>
                    <div className="text-[11px] text-stone-500">规划</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setManageSpaceId(sp.id)}
                  className="h-10 px-3 rounded-xl text-xs font-medium bg-stone-100 hover:bg-stone-200 text-stone-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  成员与设置
                </button>
                {isCurrent ? (
                  <button
                    type="button"
                    onClick={() => onEnterSpace(sp.id)}
                    className="h-10 px-3 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    进入菜谱规划
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSwitchSpace(sp.id)
                      showToast(`已切换到「${sp.name}」，下次进入将默认打开此空间`)
                    }}
                    className="h-10 px-3 rounded-xl text-xs font-semibold bg-stone-900 hover:bg-stone-800 text-white inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    切换至此空间
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Mobile Sticky Bottom Action Bar */}
      <div className="md:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 bg-white/95 backdrop-blur-md border-t border-stone-200/90 px-3 py-2 shadow-[0_-4px_14px_rgba(0,0,0,0.05)]">
        <div className="max-w-lg mx-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setError('')
              setShowJoin(true)
            }}
            className="h-11 px-3.5 rounded-xl text-xs font-medium bg-stone-100 text-stone-700 active:bg-stone-200 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Ticket className="w-4 h-4 text-amber-600" />
            邀请码加入
          </button>
          <button
            type="button"
            onClick={() => {
              setError('')
              setShowCreate(true)
            }}
            className="flex-1 h-11 px-4 rounded-xl text-sm font-semibold bg-amber-600 text-white active:bg-amber-700 shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-5 h-5" />
            新建空间
          </button>
        </div>
      </div>

      {/* Create Space Modal (Bottom Sheet on mobile) */}
      {showCreate && (
        <div
          onClick={() => setShowCreate(false)}
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <form
            onSubmit={handleCreateSpace}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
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
                className="w-full h-11 px-3.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">简介（可选）</label>
              <textarea
                rows={2}
                placeholder="记录空间用途..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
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
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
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
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <form
            onSubmit={handleJoinByCode}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-md p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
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
                className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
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
                className="col-span-2 h-11 sm:h-10 px-5 rounded-xl text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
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
