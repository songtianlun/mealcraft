import { useState, type ReactNode } from 'react'
import {
  CalendarDays,
  Check,
  ChefHat,
  ChevronDown,
  Eye,
  Home,
  KeyRound,
  LogOut,
  Settings2,
  ShieldCheck,
  User as UserIcon,
  Users,
  Utensils,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import {
  SPACE_KIND_LABELS,
  SPACE_ROLE_LABELS,
  type Space,
  type User,
} from '../types'

export type NavTab = 'logs' | 'planner' | 'dishes' | 'spaces' | 'admin'

interface LayoutProps {
  user: User
  spaces: Space[]
  currentSpace: Space | null
  pendingInviteCount: number
  activeTab: NavTab
  onSelectTab: (tab: NavTab) => void
  onSwitchSpace: (spaceId: number) => Promise<void>
  onLogout: () => void
  children: ReactNode
}

export function Layout({
  user,
  spaces,
  currentSpace,
  pendingInviteCount,
  activeTab,
  onSelectTab,
  onSwitchSpace,
  onLogout,
  children,
}: LayoutProps) {
  const [showPwdModal, setShowPwdModal] = useState(false)
  const [showSpaceSwitcher, setShowSpaceSwitcher] = useState(false)
  const [switchingId, setSwitchingId] = useState<number | null>(null)
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [pwdMsg, setPwdMsg] = useState('')
  const [pwdErr, setPwdErr] = useState('')
  const [savingPwd, setSavingPwd] = useState(false)

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault()
    setPwdErr('')
    setPwdMsg('')
    setSavingPwd(true)
    try {
      await api.changePassword(oldPwd, newPwd)
      setPwdMsg('密码修改成功')
      setOldPwd('')
      setNewPwd('')
      setTimeout(() => {
        setShowPwdModal(false)
        setPwdMsg('')
      }, 900)
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : '修改失败')
    } finally {
      setSavingPwd(false)
    }
  }

  async function handlePickSpace(spaceId: number) {
    if (currentSpace?.id === spaceId) {
      setShowSpaceSwitcher(false)
      return
    }
    setSwitchingId(spaceId)
    try {
      await onSwitchSpace(spaceId)
      setShowSpaceSwitcher(false)
    } finally {
      setSwitchingId(null)
    }
  }

  const spaceIcon = (kind?: Space['kind']) => {
    if (kind === 'global') return <Home className="w-4 h-4 text-amber-600 shrink-0" />
    if (kind === 'personal') return <UserIcon className="w-4 h-4 text-emerald-600 shrink-0" />
    return <Users className="w-4 h-4 text-sky-600 shrink-0" />
  }

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-stone-200/80">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 md:gap-5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('logs')}
              className="flex items-center gap-2 text-left group cursor-pointer shrink-0"
            >
              <img
                src="/brand/logo.webp"
                alt="MealCraft"
                width={36}
                height={36}
                className="w-8 h-8 md:w-9 md:h-9 rounded-xl shadow-sm group-hover:scale-[1.04] transition"
              />
              <div className="hidden sm:block">
                <div className="font-bold text-stone-900 text-sm md:text-base leading-tight tracking-tight">
                  MealCraft
                </div>
              </div>
            </button>

            {/* Quick Space Switcher Pill */}
            {currentSpace && (
              <button
                type="button"
                onClick={() => setShowSpaceSwitcher(true)}
                className="flex items-center gap-1.5 max-w-[190px] sm:max-w-[230px] px-2.5 py-1.5 rounded-xl bg-stone-100/90 hover:bg-amber-50 border border-stone-200/80 hover:border-amber-300/80 transition cursor-pointer min-w-0"
                title="点击切换家庭/菜谱空间"
              >
                {spaceIcon(currentSpace.kind)}
                <span className="text-xs sm:text-sm font-semibold text-stone-800 truncate">
                  {currentSpace.name}
                </span>
                {currentSpace.my_role === 'viewer' && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 shrink-0">
                    旁观
                  </span>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              </button>
            )}

            <nav className="hidden md:flex items-center gap-1">
              <DesktopNavButton
                active={activeTab === 'logs'}
                onClick={() => onSelectTab('logs')}
                icon={<Utensils className="w-4 h-4" />}
                label="今日饮食"
              />
              <DesktopNavButton
                active={activeTab === 'planner'}
                onClick={() => onSelectTab('planner')}
                icon={<CalendarDays className="w-4 h-4" />}
                label="菜谱规划"
              />
              <DesktopNavButton
                active={activeTab === 'dishes'}
                onClick={() => onSelectTab('dishes')}
                icon={<ChefHat className="w-4 h-4" />}
                label="菜品库"
              />
              <DesktopNavButton
                active={activeTab === 'spaces'}
                onClick={() => onSelectTab('spaces')}
                icon={<Home className="w-4 h-4" />}
                label="家庭空间"
                badge={pendingInviteCount}
              />
              {user.role === 'admin' && (
                <DesktopNavButton
                  active={activeTab === 'admin'}
                  onClick={() => onSelectTab('admin')}
                  icon={<ShieldCheck className="w-4 h-4" />}
                  label="系统管理"
                />
              )}
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 text-sm text-stone-600 bg-stone-100/80 px-3 py-1.5 rounded-full">
              <span className="font-medium text-stone-800">{user.display_name || user.username}</span>
              {user.role === 'admin' && (
                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                  管理员
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowPwdModal(true)}
              title="修改密码"
              className="p-2 rounded-xl text-stone-500 hover:text-stone-800 hover:bg-stone-100 active:bg-stone-200 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="退出登录"
              className="p-2 rounded-xl text-stone-500 hover:text-red-600 hover:bg-red-50 active:bg-red-100 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-40 md:py-6">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="主导航"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200/90 shadow-[0_-4px_16px_rgba(0,0,0,0.04)] pb-[env(safe-area-inset-bottom)]"
      >
        <div
          className={`grid ${
            user.role === 'admin' ? 'grid-cols-5' : 'grid-cols-4'
          } h-16 max-w-lg mx-auto px-1`}
        >
          <MobileTabButton
            active={activeTab === 'logs'}
            onClick={() => onSelectTab('logs')}
            icon={<Utensils className="w-5 h-5" />}
            label="饮食"
          />
          <MobileTabButton
            active={activeTab === 'planner'}
            onClick={() => onSelectTab('planner')}
            icon={<CalendarDays className="w-5 h-5" />}
            label="规划"
          />
          <MobileTabButton
            active={activeTab === 'dishes'}
            onClick={() => onSelectTab('dishes')}
            icon={<ChefHat className="w-5 h-5" />}
            label="菜品库"
          />
          <MobileTabButton
            active={activeTab === 'spaces'}
            onClick={() => onSelectTab('spaces')}
            icon={<Home className="w-5 h-5" />}
            label="家庭"
            badge={pendingInviteCount}
          />
          {user.role === 'admin' && (
            <MobileTabButton
              active={activeTab === 'admin'}
              onClick={() => onSelectTab('admin')}
              icon={<ShieldCheck className="w-5 h-5" />}
              label="管理"
            />
          )}
        </div>
      </nav>

      {/* Space Switcher Sheet / Modal */}
      {showSpaceSwitcher && (
        <div
          onClick={() => setShowSpaceSwitcher(false)}
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-md max-h-[82dvh] flex flex-col overflow-hidden"
          >
            <div className="px-5 pt-3 sm:pt-4 pb-3 border-b border-stone-100 shrink-0">
              <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-stone-900">切换家庭 / 菜谱空间</h3>
                  <p className="text-xs text-stone-500 mt-0.5">切换后服务器将记住本次空间作为下次默认入口</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSpaceSwitcher(false)}
                  className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {spaces.map((sp) => {
                const isActive = sp.id === currentSpace?.id
                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={switchingId !== null}
                    onClick={() => handlePickSpace(sp.id)}
                    className={`w-full text-left px-3.5 py-3 rounded-2xl border flex items-center justify-between gap-3 transition cursor-pointer ${
                      isActive
                        ? 'bg-amber-50/90 border-amber-300'
                        : 'bg-white border-stone-200/70 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center shrink-0">
                        {spaceIcon(sp.kind)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm text-stone-900 truncate">
                            {sp.name}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 shrink-0">
                            {SPACE_KIND_LABELS[sp.kind]}
                          </span>
                        </div>
                        <div className="text-xs text-stone-500 mt-0.5 flex items-center gap-2">
                          <span>{sp.dish_count} 道菜 · {sp.plan_count} 份规划</span>
                          <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                            {sp.my_role === 'viewer' && <Eye className="w-3 h-3" />}
                            {SPACE_ROLE_LABELS[sp.my_role]}
                          </span>
                        </div>
                      </div>
                    </div>
                    {isActive && (
                      <div className="w-6 h-6 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </button>
                )
              })}
            </div>

            <div className="px-4 pt-2.5 pb-[calc(0.9rem+env(safe-area-inset-bottom))] sm:py-3 border-t border-stone-100 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowSpaceSwitcher(false)
                  onSelectTab('spaces')
                }}
                className="w-full h-11 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Settings2 className="w-4 h-4" />
                管理家庭空间与成员邀请
                {pendingInviteCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 text-[11px] rounded-full bg-red-500 text-white font-semibold">
                    {pendingInviteCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-stone-200 w-full sm:max-w-sm p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6">
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-stone-900">修改密码</h3>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-2 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">原密码</label>
                <input
                  type="password"
                  required
                  value={oldPwd}
                  onChange={(e) => setOldPwd(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">新密码（至少 6 位）</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                />
              </div>
              {pwdErr && <p className="text-sm text-red-600">{pwdErr}</p>}
              {pwdMsg && <p className="text-sm text-emerald-700">{pwdMsg}</p>}
              <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-4 py-2.5 sm:py-2 rounded-xl text-sm font-medium text-stone-600 bg-stone-100 sm:bg-transparent hover:bg-stone-200 sm:hover:bg-stone-100 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-4 py-2.5 sm:py-2 rounded-xl text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingPwd ? '保存中...' : '确认修改'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function DesktopNavButton({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
  badge?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
        active
          ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80'
          : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
      }`}
    >
      {icon}
      <span>{label}</span>
      {badge && badge > 0 ? (
        <span className="px-1.5 py-0.2 text-[11px] rounded-full bg-red-500 text-white font-semibold">
          {badge}
        </span>
      ) : null}
    </button>
  )
}

function MobileTabButton({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
  badge?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center gap-1 rounded-xl my-1 transition active:scale-95 cursor-pointer ${
        active ? 'text-amber-700 font-semibold' : 'text-stone-500 font-medium'
      }`}
    >
      <div
        className={`relative px-3.5 py-1 rounded-full transition ${
          active ? 'bg-amber-100/90 text-amber-700' : 'text-stone-500'
        }`}
      >
        {icon}
        {badge && badge > 0 ? (
          <span className="absolute -top-0.5 right-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {badge}
          </span>
        ) : null}
      </div>
      <span className="text-[11px] leading-none">{label}</span>
    </button>
  )
}
