import { Fragment, useState, type ReactNode } from 'react'
import {
  CalendarDays,
  Check,
  ChefHat,
  ChevronsUpDown,
  Eye,
  Home,
  KeyRound,
  LogOut,
  MailCheck,
  Settings2,
  ShieldCheck,
  User as UserIcon,
  Users,
  Utensils,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { ThemeSwitch } from './ThemeSwitch'
import {
  SPACE_KIND_LABELS,
  SPACE_ROLE_LABELS,
  type Space,
  type User,
} from '../types'

export type NavTab = 'logs' | 'planner' | 'dishes' | 'spaces' | 'notifications' | 'admin'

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

interface NavItem {
  tab: NavTab
  label: string
  short: string
  icon: typeof Utensils
  badge?: number
}

function SpaceIcon({ kind, className = 'w-4 h-4' }: { kind?: Space['kind']; className?: string }) {
  if (kind === 'global') return <Home className={className} />
  if (kind === 'personal') return <UserIcon className={className} />
  return <Users className={className} />
}

const SPACE_TINT: Record<Space['kind'], string> = {
  global: 'bg-brand-100 text-brand-700',
  personal: 'bg-amber-100 text-amber-700',
  custom: 'bg-sky-100 text-sky-700',
}

function spaceTint(kind?: Space['kind']) {
  return (kind && SPACE_TINT[kind]) || SPACE_TINT.custom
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
  const [showAccountMenu, setShowAccountMenu] = useState(false)
  const [switchingId, setSwitchingId] = useState<number | null>(null)
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [pwdMsg, setPwdMsg] = useState('')
  const [pwdErr, setPwdErr] = useState('')
  const [savingPwd, setSavingPwd] = useState(false)

  const displayName = user.display_name || user.username
  const initial = displayName.trim().slice(0, 1).toUpperCase() || 'U'

  const navItems: NavItem[] = [
    { tab: 'logs', label: '饮食记录', short: '饮食', icon: Utensils },
    { tab: 'planner', label: '菜谱规划', short: '规划', icon: CalendarDays },
    { tab: 'dishes', label: '菜品库', short: '菜品', icon: ChefHat },
    { tab: 'spaces', label: '家庭空间', short: '家庭', icon: Home, badge: pendingInviteCount },
  ]
  // Settings-like pages: a separate sidebar group on desktop, the account menu on phones,
  // so the bottom tab bar keeps four roomy targets.
  const settingItems: NavItem[] = [
    { tab: 'notifications', label: '定时邮件', short: '邮件', icon: MailCheck },
  ]
  if (user.role === 'admin') {
    settingItems.push({ tab: 'admin', label: '系统管理', short: '管理', icon: ShieldCheck })
  }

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

  function openPasswordModal() {
    setShowAccountMenu(false)
    setPwdErr('')
    setPwdMsg('')
    setShowPwdModal(true)
  }

  const avatar = (size: string) => (
    <span
      className={`${size} rounded-full bg-primary text-white font-semibold flex items-center justify-center shrink-0`}
    >
      {initial}
    </span>
  )

  const accountMenu = showAccountMenu && (
    <>
      <div className="fixed inset-0 z-40" onClick={() => setShowAccountMenu(false)} />
      <div className="absolute z-50 w-60 bg-surface rounded-2xl shadow-[var(--shadow-float)] border border-stone-200/80 p-1.5 animate-pop-in right-0 top-full mt-2 lg:right-auto lg:left-0 lg:top-auto lg:bottom-full lg:mt-0 lg:mb-2">
        <div className="px-3 py-2.5 flex items-center gap-2.5">
          {avatar('w-9 h-9 text-sm')}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-stone-900 truncate">{displayName}</div>
            <div className="text-xs text-stone-500 truncate">
              @{user.username}
              {user.role === 'admin' && ' · 管理员'}
            </div>
          </div>
        </div>
        <div className="px-1.5 pb-1.5">
          <ThemeSwitch />
        </div>
        <div className="h-px bg-stone-100 my-1" />
        <button
          type="button"
          onClick={() => {
            setShowAccountMenu(false)
            onSelectTab('notifications')
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-stone-700 hover:bg-stone-100 cursor-pointer"
        >
          <MailCheck className="w-4 h-4 text-stone-400" />
          <span className="flex-1 text-left">定时邮件</span>
          <span className="text-xs text-stone-400 truncate max-w-28">{user.email || '未设置'}</span>
        </button>
        {user.role === 'admin' && (
          <button
            type="button"
            onClick={() => {
              setShowAccountMenu(false)
              onSelectTab('admin')
            }}
            className="lg:hidden w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-stone-400" />
            系统管理
          </button>
        )}
        <button
          type="button"
          onClick={openPasswordModal}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-stone-700 hover:bg-stone-100 cursor-pointer"
        >
          <KeyRound className="w-4 h-4 text-stone-400" />
          修改密码
        </button>
        <button
          type="button"
          onClick={() => {
            setShowAccountMenu(false)
            onLogout()
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-red-600 hover:bg-red-50 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          退出登录
        </button>
      </div>
    </>
  )

  return (
    <div className="min-h-dvh">
      {/* ---------- Desktop sidebar ---------- */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-30 w-64 flex-col border-r border-stone-200/70 bg-surface/60 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => onSelectTab('logs')}
          className="flex items-center gap-2.5 px-6 h-16 shrink-0 cursor-pointer"
        >
          <img
            src="/brand/logo.webp"
            alt="MealCraft"
            width={32}
            height={32}
            className="w-8 h-8 rounded-[10px] shadow-sm"
          />
          <span className="font-bold text-[17px] text-stone-900 tracking-tight">MealCraft</span>
        </button>

        {currentSpace && (
          <div className="px-3 pb-3">
            <button
              type="button"
              onClick={() => setShowSpaceSwitcher(true)}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-surface border border-stone-200/80 shadow-[var(--shadow-card)] hover:border-stone-300 transition cursor-pointer text-left"
            >
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${spaceTint(
                  currentSpace.kind
                )}`}
              >
                <SpaceIcon kind={currentSpace.kind} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-stone-900 truncate">
                  {currentSpace.name}
                </span>
                <span className="block text-[11px] text-stone-500 truncate">
                  {SPACE_KIND_LABELS[currentSpace.kind]} · {SPACE_ROLE_LABELS[currentSpace.my_role]}
                </span>
              </span>
              <ChevronsUpDown className="w-4 h-4 text-stone-400 shrink-0" />
            </button>
          </div>
        )}

        <nav aria-label="主导航" className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
          {[...navItems, ...settingItems].map((item) => {
            const Icon = item.icon
            const active = activeTab === item.tab
            return (
              <Fragment key={item.tab}>
              {item === settingItems[0] && <div className="section-label px-3 pt-5 pb-1.5">设置</div>}
              <button
                type="button"
                onClick={() => onSelectTab(item.tab)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 h-10 px-3 rounded-xl text-sm transition cursor-pointer ${
                  active
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-stone-600 font-medium hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] ${active ? 'text-brand-600' : 'text-stone-400'}`} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge ? (
                  <span className="min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-semibold flex items-center justify-center">
                    {item.badge}
                  </span>
                ) : null}
              </button>
              </Fragment>
            )
          })}
        </nav>

        <div className="relative p-3 border-t border-stone-200/70">
          <button
            type="button"
            onClick={() => setShowAccountMenu((v) => !v)}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-stone-100 transition cursor-pointer text-left"
          >
            {avatar('w-8 h-8 text-sm')}
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-stone-900 truncate">
                {displayName}
              </span>
              <span className="block text-[11px] text-stone-500 truncate">
                {user.role === 'admin' ? '管理员' : '成员'}
              </span>
            </span>
            <ChevronsUpDown className="w-4 h-4 text-stone-400 shrink-0" />
          </button>
          {accountMenu}
        </div>
      </aside>

      {/* ---------- Mobile / tablet top bar ---------- */}
      <header className="lg:hidden sticky top-0 z-30 bg-canvas/85 backdrop-blur-xl border-b border-stone-200/60">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('logs')}
              className="shrink-0 cursor-pointer"
              aria-label="MealCraft 首页"
            >
              <img
                src="/brand/logo.webp"
                alt="MealCraft"
                width={32}
                height={32}
                className="w-8 h-8 rounded-[10px] shadow-sm"
              />
            </button>
            {currentSpace && (
              <button
                type="button"
                onClick={() => setShowSpaceSwitcher(true)}
                className="flex items-center gap-1.5 min-w-0 h-8 pl-1 pr-2 rounded-full bg-surface border border-stone-200/80 shadow-[var(--shadow-card)] cursor-pointer"
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${spaceTint(
                    currentSpace.kind
                  )}`}
                >
                  <SpaceIcon kind={currentSpace.kind} className="w-3.5 h-3.5" />
                </span>
                <span className="text-[13px] font-semibold text-stone-800 truncate max-w-[45vw]">
                  {currentSpace.name}
                </span>
                {currentSpace.my_role === 'viewer' && (
                  <Eye className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                )}
                <ChevronsUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowAccountMenu((v) => !v)}
              aria-label="账户菜单"
              className="rounded-full cursor-pointer ring-2 ring-surface shadow-sm"
            >
              {avatar('w-8 h-8 text-sm')}
            </button>
            <div className="lg:hidden">{accountMenu}</div>
          </div>
        </div>
      </header>

      {/* ---------- Main ---------- */}
      <main className="lg:pl-64 overflow-x-clip">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-5 pb-[calc(9rem+env(safe-area-inset-bottom))] lg:pt-9 lg:pb-12">
          {children}
        </div>
      </main>

      {/* ---------- Mobile bottom tab bar ---------- */}
      <nav
        aria-label="主导航"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/90 backdrop-blur-xl border-t border-stone-200/70 pb-[env(safe-area-inset-bottom)]"
      >
        <div
          className="grid h-16 max-w-lg mx-auto"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.tab
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => onSelectTab(item.tab)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 transition active:scale-95 cursor-pointer ${
                  active ? 'text-brand-600' : 'text-stone-400'
                }`}
              >
                <span
                  className={`absolute top-0 h-0.5 w-8 rounded-full transition ${
                    active ? 'bg-brand-500' : 'bg-transparent'
                  }`}
                />
                <span className="relative">
                  <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.2 : 1.8} />
                  {item.badge ? (
                    <span className="absolute -top-1 -right-2 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-surface">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className={`text-[11px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>
                  {item.short}
                </span>
              </button>
            )
          })}
        </div>
      </nav>

      {/* ---------- Space switcher ---------- */}
      {showSpaceSwitcher && (
        <div onClick={() => setShowSpaceSwitcher(false)} className="overlay">
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet sm:max-w-md max-h-[82dvh] flex flex-col overflow-hidden"
          >
            <div className="px-5 pt-3 sm:pt-5 pb-3 shrink-0">
              <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3 sm:hidden" />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-stone-900">切换空间</h3>
                  <p className="text-xs text-stone-500 mt-0.5">下次登录将默认进入所选空间</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSpaceSwitcher(false)}
                  className="btn-icon -mr-2 -mt-1"
                  aria-label="关闭"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-2 space-y-1">
              {spaces.map((sp) => {
                const isActive = sp.id === currentSpace?.id
                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={switchingId !== null}
                    onClick={() => handlePickSpace(sp.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-3 transition cursor-pointer ${
                      isActive ? 'bg-brand-50' : 'hover:bg-stone-50'
                    }`}
                  >
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${spaceTint(
                        sp.kind
                      )}`}
                    >
                      <SpaceIcon kind={sp.kind} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-stone-900 truncate">{sp.name}</span>
                        <span className="chip bg-stone-100 text-stone-500 shrink-0">
                          {SPACE_KIND_LABELS[sp.kind]}
                        </span>
                      </span>
                      <span className="block text-xs text-stone-500 mt-0.5">
                        {sp.dish_count} 道菜 · {sp.plan_count} 份规划 · {SPACE_ROLE_LABELS[sp.my_role]}
                      </span>
                    </span>
                    {switchingId === sp.id ? (
                      <span className="w-5 h-5 rounded-full border-2 border-stone-200 border-t-brand-500 animate-spin shrink-0" />
                    ) : isActive ? (
                      <span className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div className="px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-stone-100 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowSpaceSwitcher(false)
                  onSelectTab('spaces')
                }}
                className="btn btn-ghost w-full mt-1"
              >
                <Settings2 className="w-4 h-4" />
                管理空间与成员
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

      {/* ---------- Password ---------- */}
      {showPwdModal && (
        <div className="overlay" onClick={() => setShowPwdModal(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet sm:max-w-sm p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6"
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-stone-900">修改密码</h3>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="btn-icon -mr-2"
                aria-label="关闭"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <label className="block">
                <span className="block text-sm font-medium text-stone-700 mb-1.5">原密码</span>
                <input
                  type="password"
                  required
                  value={oldPwd}
                  onChange={(e) => setOldPwd(e.target.value)}
                  className="field h-11"
                />
              </label>
              <label className="block">
                <span className="block text-sm font-medium text-stone-700 mb-1.5">新密码</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="至少 6 位"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="field h-11"
                />
              </label>
              {pwdErr && <p className="text-sm text-red-600">{pwdErr}</p>}
              {pwdMsg && <p className="text-sm text-amber-700">{pwdMsg}</p>}
              <div className="grid grid-cols-2 gap-2 pt-2">
                <button type="button" onClick={() => setShowPwdModal(false)} className="btn btn-secondary">
                  取消
                </button>
                <button type="submit" disabled={savingPwd} className="btn btn-primary">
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
