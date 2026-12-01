import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, setActiveSpaceId } from './api/client'
import { Layout, type NavTab } from './components/Layout'
import { AdminPage } from './pages/AdminPage'
import { AuthPage } from './pages/AuthPage'
import { DishesPage } from './pages/DishesPage'
import { PlannerPage } from './pages/PlannerPage'
import { SpacesPage } from './pages/SpacesPage'
import type { AuthStatus, Space, SpaceInvitation, User } from './types'

const PENDING_SPACE_INVITE_KEY = 'mealcraft_pending_space_invite'

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [currentSpaceId, setCurrentSpaceId] = useState<number | null>(null)
  const [pendingInvitations, setPendingInvitations] = useState<SpaceInvitation[]>([])
  const [checking, setChecking] = useState(true)
  const [activeTab, setActiveTab] = useState<NavTab>('planner')
  const [dishCount, setDishCount] = useState<number>(0)
  const [banner, setBanner] = useState<string>('')

  const currentSpace = useMemo(
    () => spaces.find((s) => s.id === currentSpaceId) || spaces[0] || null,
    [spaces, currentSpaceId]
  )

  const refreshDishCount = useCallback(async () => {
    try {
      const res = await api.listDishes()
      setDishCount(res.dishes?.length || 0)
    } catch {
      setDishCount(0)
    }
  }, [])

  const loadSpaces = useCallback(async () => {
    const res = await api.listSpaces()
    const list = res.spaces || []
    setSpaces(list)
    setPendingInvitations(res.pending_invitations || [])
    const targetId = res.current_space_id || list[0]?.id || null
    setActiveSpaceId(targetId)
    setCurrentSpaceId(targetId)
    if (targetId) {
      await refreshDishCount()
    }
  }, [refreshDishCount])

  const consumePendingSpaceInvite = useCallback(async () => {
    const urlCode = new URLSearchParams(window.location.search).get('space_invite')
    const storedCode = sessionStorage.getItem(PENDING_SPACE_INVITE_KEY)
    const code = (urlCode || storedCode || '').trim()
    if (!code) return
    sessionStorage.removeItem(PENDING_SPACE_INVITE_KEY)
    if (urlCode) {
      window.history.replaceState({}, '', '/')
    }
    try {
      const res = await api.joinSpaceByCode(code)
      setBanner(`已通过邀请加入并切换到「${res.space.name}」`)
      setTimeout(() => setBanner(''), 4000)
    } catch (err) {
      setBanner(err instanceof Error ? err.message : '空间邀请码无效或已过期')
      setTimeout(() => setBanner(''), 4000)
    }
  }, [])

  const bootstrap = useCallback(async () => {
    setChecking(true)
    try {
      // Preserve ?space_invite=CODE across login/register if not signed in yet.
      const urlSpaceInvite = new URLSearchParams(window.location.search).get('space_invite')
      if (urlSpaceInvite) {
        sessionStorage.setItem(PENDING_SPACE_INVITE_KEY, urlSpaceInvite.trim())
      }

      const st = await api.authStatus()
      setAuthStatus(st)
      try {
        const me = await api.me()
        setUser(me.user)
        await consumePendingSpaceInvite()
        await loadSpaces()
      } catch {
        setUser(null)
        setActiveSpaceId(null)
      }
    } finally {
      setChecking(false)
    }
  }, [consumePendingSpaceInvite, loadSpaces])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  async function handleSwitchSpace(spaceId: number) {
    const res = await api.setCurrentSpace(spaceId)
    setActiveSpaceId(res.current_space_id)
    setCurrentSpaceId(res.current_space_id)
    await loadSpaces()
  }

  async function handleLogout() {
    await api.logout()
    setUser(null)
    setSpaces([])
    setCurrentSpaceId(null)
    setPendingInvitations([])
    setActiveSpaceId(null)
    const st = await api.authStatus()
    setAuthStatus(st)
  }

  if (checking || !authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center text-stone-400 text-sm">
        正在加载 MealCraft...
      </div>
    )
  }

  if (!user) {
    return (
      <AuthPage
        status={authStatus}
        onAuthenticated={async (u) => {
          setUser(u)
          setActiveTab('planner')
          await consumePendingSpaceInvite()
          await loadSpaces()
        }}
      />
    )
  }

  return (
    <Layout
      user={user}
      spaces={spaces}
      currentSpace={currentSpace}
      pendingInviteCount={pendingInvitations.length}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onSwitchSpace={handleSwitchSpace}
      onLogout={handleLogout}
    >
      {banner && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          {banner}
        </div>
      )}

      {activeTab === 'planner' && (
        <PlannerPage
          currentSpace={currentSpace}
          dishCount={dishCount}
          onGoToDishes={() => setActiveTab('dishes')}
          onPlansChanged={() => {
            void loadSpaces()
          }}
        />
      )}
      {activeTab === 'dishes' && (
        <DishesPage
          currentSpace={currentSpace}
          onDishesChanged={() => {
            void loadSpaces()
          }}
        />
      )}
      {activeTab === 'spaces' && (
        <SpacesPage
          currentUser={user}
          spaces={spaces}
          currentSpaceId={currentSpaceId}
          pendingInvitations={pendingInvitations}
          onSwitchSpace={handleSwitchSpace}
          onRefreshSpaces={loadSpaces}
          onEnterSpace={async (id) => {
            if (id !== currentSpaceId) {
              await handleSwitchSpace(id)
            }
            setActiveTab('planner')
          }}
        />
      )}
      {activeTab === 'admin' && user.role === 'admin' && <AdminPage currentUser={user} />}
    </Layout>
  )
}
