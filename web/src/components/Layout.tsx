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
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-stone-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onSelectTab('planner')}
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shadow-sm group-hover:bg-amber-700 transition">
                <ChefHat className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-stone-900 leading-tight tracking-tight">MealCraft</div>
                <div className="text-[11px] text-stone-500 hidden sm:block">日常菜谱与采买规划</div>
              </div>
            </button>

            <nav className="hidden md:flex items-center gap-1">
              <NavButton
                active={activeTab === 'planner'}
                onClick={() => onSelectTab('planner')}
                icon={<CalendarDays className="w-4 h-4" />}
                label="菜谱规划"
              />
              <NavButton
                active={activeTab === 'dishes'}
                onClick={() => onSelectTab('dishes')}
                icon={<ChefHat className="w-4 h-4" />}
                label="我的菜品库"
              />
              {user.role === 'admin' && (
                <NavButton
                  active={activeTab === 'admin'}
                  onClick={() => onSelectTab('admin')}
                  icon={<ShieldCheck className="w-4 h-4" />}
                  label="系统管理"
                />
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-2 text-sm text-stone-600 bg-stone-100/80 px-3 py-1.5 rounded-full">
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
              className="p-2 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-stone-100 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="退出登录"
              className="p-2 rounded-lg text-stone-500 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile nav bar */}
        <div className="md:hidden border-t border-stone-100 px-3 py-1.5 flex items-center justify-around bg-white">
          <NavButton
            active={activeTab === 'planner'}
            onClick={() => onSelectTab('planner')}
            icon={<CalendarDays className="w-4 h-4" />}
            label="菜谱规划"
            compact
          />
          <NavButton
            active={activeTab === 'dishes'}
            onClick={() => onSelectTab('dishes')}
            icon={<ChefHat className="w-4 h-4" />}
            label="菜品库"
            compact
          />
          {user.role === 'admin' && (
            <NavButton
              active={activeTab === 'admin'}
              onClick={() => onSelectTab('admin')}
              icon={<ShieldCheck className="w-4 h-4" />}
              label="管理"
              compact
            />
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>

      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-stone-200 w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-stone-900">修改密码</h3>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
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
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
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
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                />
              </div>
              {pwdErr && <p className="text-sm text-red-600">{pwdErr}</p>}
              {pwdMsg && <p className="text-sm text-emerald-700">{pwdMsg}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-stone-600 hover:bg-stone-100 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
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

function NavButton({
  active,
  onClick,
  icon,
  label,
  compact,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
  compact?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg font-medium transition cursor-pointer ${
        compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
      } ${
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
