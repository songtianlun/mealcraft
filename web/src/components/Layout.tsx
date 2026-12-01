import { useState, type ReactNode } from 'react'
import { CalendarDays, ChefHat, KeyRound, LogOut, ShieldCheck, X } from 'lucide-react'
import { api } from '../api/client'
import type { User } from '../types'

export type NavTab = 'planner' | 'dishes' | 'admin'

interface LayoutProps {
  user: User
  activeTab: NavTab
  onSelectTab: (tab: NavTab) => void
  onLogout: () => void
  children: ReactNode
}

export function Layout({ user, activeTab, onSelectTab, onLogout, children }: LayoutProps) {
  const [showPwdModal, setShowPwdModal] = useState(false)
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

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Top Header: compact on mobile, full nav on desktop */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-stone-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onSelectTab('planner')}
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shadow-sm group-hover:bg-amber-700 transition">
                <ChefHat className="w-4 h-4 md:w-5 md:h-5" />
              </div>
              <div>
                <div className="font-bold text-stone-900 text-sm md:text-base leading-tight tracking-tight">
                  MealCraft
                </div>
                <div className="text-[11px] text-stone-500 hidden sm:block">日常菜谱与采买规划</div>
              </div>
            </button>

            <nav className="hidden md:flex items-center gap-1">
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
                label="我的菜品库"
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

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm text-stone-600 bg-stone-100/80 px-2.5 sm:px-3 py-1.5 rounded-full max-w-[140px] sm:max-w-none">
              <span className="font-medium text-stone-800 truncate">
                {user.display_name || user.username}
              </span>
              {user.role === 'admin' && (
                <span className="text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                  管理
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowPwdModal(true)}
              title="修改密码"
              className="p-2.5 md:p-2 rounded-xl text-stone-500 hover:text-stone-800 hover:bg-stone-100 active:bg-stone-200 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="退出登录"
              className="p-2.5 md:p-2 rounded-xl text-stone-500 hover:text-red-600 hover:bg-red-50 active:bg-red-100 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content: extra bottom space on mobile for sticky action bar + bottom tab bar */}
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
            user.role === 'admin' ? 'grid-cols-3' : 'grid-cols-2'
          } h-16 max-w-lg mx-auto px-2`}
        >
          <MobileTabButton
            active={activeTab === 'planner'}
            onClick={() => onSelectTab('planner')}
            icon={<CalendarDays className="w-5 h-5" />}
            label="菜谱规划"
          />
          <MobileTabButton
            active={activeTab === 'dishes'}
            onClick={() => onSelectTab('dishes')}
            icon={<ChefHat className="w-5 h-5" />}
            label="菜品库"
          />
          {user.role === 'admin' && (
            <MobileTabButton
              active={activeTab === 'admin'}
              onClick={() => onSelectTab('admin')}
              icon={<ShieldCheck className="w-5 h-5" />}
              label="系统管理"
            />
          )}
        </div>
      </nav>

      {/* Password Modal: Bottom Sheet on mobile, centered on desktop */}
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
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
        active
          ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80'
          : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function MobileTabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-1 rounded-xl my-1 transition active:scale-95 cursor-pointer ${
        active ? 'text-amber-700 font-semibold' : 'text-stone-500 font-medium'
      }`}
    >
      <div
        className={`px-4 py-1 rounded-full transition ${
          active ? 'bg-amber-100/90 text-amber-700' : 'text-stone-500'
        }`}
      >
        {icon}
      </div>
      <span className="text-[11px] leading-none">{label}</span>
    </button>
  )
}
