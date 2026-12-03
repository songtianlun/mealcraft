import { useEffect, useState } from 'react'
import { ShieldAlert, Ticket, UserPlus } from 'lucide-react'
import { api } from '../api/client'
import type { AuthStatus, User } from '../types'

interface AuthPageProps {
  status: AuthStatus
  onAuthenticated: (user: User) => void
}

export function AuthPage({ status, onAuthenticated }: AuthPageProps) {
  const initialInvite = new URLSearchParams(window.location.search).get('invite') || ''
  const canRegister = !status.has_admin || status.allow_registration || status.allow_invite_registration
  const [mode, setMode] = useState<'login' | 'register'>(() =>
    !status.has_admin || (initialInvite && canRegister) ? 'register' : 'login'
  )
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState(initialInvite)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!status.has_admin) {
      setMode('register')
    }
  }, [status.has_admin])

  const needInvite = status.has_admin && !status.allow_registration && status.allow_invite_registration

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (mode === 'login') {
        const res = await api.login(username, password)
        onAuthenticated(res.user)
      } else {
        const res = await api.register({
          username,
          display_name: displayName || username,
          password,
          invite_code: inviteCode,
        })
        if (window.location.search.includes('invite=')) {
          window.history.replaceState({}, '', '/')
        }
        onAuthenticated(res.user)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-amber-50/70 via-[#faf8f5] to-stone-100">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-stone-200/80 overflow-hidden">
        <div className="px-7 pt-8 pb-5 text-center">
          <img
            src="/brand/logo.webp"
            alt="MealCraft"
            width={64}
            height={64}
            className="w-16 h-16 mx-auto rounded-2xl shadow-md mb-3"
          />
          <h1 className="text-2xl font-bold text-stone-900 tracking-tight">MealCraft</h1>
          <p className="text-sm text-stone-500 mt-1">日常菜谱规划、饮食记录与一站式采买清单</p>
        </div>

        {!status.has_admin && (
          <div className="mx-7 mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-semibold">首次运行 · 初始化管理员</p>
              <p className="mt-0.5 text-amber-800/90">
                第一个注册的账号将自动成为系统管理员，可在后台控制开放注册、邀请注册及用户管理。
              </p>
            </div>
          </div>
        )}

        {status.has_admin && canRegister && (
          <div className="mx-7 mb-4 grid grid-cols-2 p-1 rounded-xl bg-stone-100">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError('')
              }}
              className={`py-2 text-sm font-medium rounded-lg transition cursor-pointer ${
                mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              登录账号
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register')
                setError('')
              }}
              className={`py-2 text-sm font-medium rounded-lg transition cursor-pointer ${
                mode === 'register' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              {needInvite ? '邀请注册' : '注册账号'}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="px-7 pb-8 space-y-4">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">用户名</label>
            <input
              type="text"
              required
              autoComplete="username"
              placeholder="字母、数字或 . _ @ -"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">昵称（可选）</label>
              <input
                type="text"
                placeholder="例如：大厨小明"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">密码</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 6 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'register' ? '至少 6 位字符' : '请输入密码'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
            />
          </div>

          {mode === 'register' && status.has_admin && (needInvite || inviteCode) && (
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1 flex items-center gap-1.5">
                <Ticket className="w-4 h-4 text-amber-600" />
                邀请码 {needInvite ? '*' : '（可选）'}
              </label>
              <input
                type="text"
                required={needInvite}
                placeholder="例如：ABCD-EFGH"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 uppercase tracking-wider font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-medium shadow-sm disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {mode === 'register' && <UserPlus className="w-4 h-4" />}
            {loading
              ? '提交中...'
              : !status.has_admin
              ? '创建管理员账号并进入'
              : mode === 'login'
              ? '登录'
              : '完成注册'}
          </button>

          {status.has_admin && !canRegister && (
            <p className="text-center text-xs text-stone-400 pt-1">
              管理员已关闭公开注册，如需账号请联系管理员直接添加
            </p>
          )}
        </form>
      </div>
    </div>
  )
}
