import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, setActiveSpaceId } from './api/client'
import { Layout, type NavTab } from './components/Layout'
import { Callout } from './components/ui'
import { AdminPage } from './pages/AdminPage'
import { AuthPage } from './pages/AuthPage'
import { DishesPage } from './pages/DishesPage'
import { MailPoliciesPage } from './pages/MailPoliciesPage'
import { MealLogPage, getTodayString, type MealLogView } from './pages/MealLogPage'
import { PlannerPage } from './pages/PlannerPage'
import { SpacesPage } from './pages/SpacesPage'
import { isTakeout, type AuthStatus, type Space, type SpaceInvitation, type User } from './types'

const PENDING_SPACE_INVITE_KEY = 'mealcraft_pending_space_invite'

interface AppRoute {
  tab: NavTab
  planId: number | null
  logDate?: string | null
  logView?: MealLogView
}

function parseRouteFromPath(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/'
  const planMatch = clean.match(/^\/plans\/(\d+)$/)
  if (planMatch) {
    const id = Number(planMatch[1])
    if (Number.isInteger(id) && id > 0) {
      return { tab: 'planner', planId: id }
    }
  }
  if (clean === '/plans') return { tab: 'planner', planId: null }
  const logDateMatch = clean.match(/^\/logs\/(\d{4}-\d{2}-\d{2})$/)
  if (logDateMatch) {
    return { tab: 'logs', planId: null, logDate: logDateMatch[1] }
  }
  if (clean === '/logs/all') return { tab: 'logs', planId: null, logDate: null, logView: 'all' }
  if (clean === '/logs/stats') return { tab: 'logs', planId: null, logDate: null, logView: 'stats' }
  if (clean === '/logs' || clean === '/') return { tab: 'logs', planId: null, logDate: null }
  if (clean === '/dishes') return { tab: 'dishes', planId: null }
  if (clean === '/spaces') return { tab: 'spaces', planId: null }
  if (clean === '/notifications') return { tab: 'notifications', planId: null }
  if (clean === '/admin') return { tab: 'admin', planId: null }
  return { tab: 'logs', planId: null, logDate: null }
}

function routeToPath(route: AppRoute): string {
  if (route.tab === 'logs') {
    if (route.logView === 'all') return '/logs/all'
    if (route.logView === 'stats') return '/logs/stats'
    if (route.logDate && route.logDate !== getTodayString()) {
      return `/logs/${route.logDate}`
    }
    return '/'
  }
  if (route.tab === 'planner') {
    return route.planId !== null ? `/plans/${route.planId}` : '/plans'
  }
  if (route.tab === 'notifications') return '/notifications'
  return `/${route.tab}`
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [currentSpaceId, setCurrentSpaceId] = useState<number | null>(null)
  const [pendingInvitations, setPendingInvitations] = useState<SpaceInvitation[]>([])
  const [checking, setChecking] = useState(true)
  const [route, setRoute] = useState<AppRoute>(() => parseRouteFromPath(window.location.pathname))
  const [dishCount, setDishCount] = useState<number>(0)
  const [banner, setBanner] = useState<string>('')

  const activeTab = route.tab
  const selectedPlanId = route.planId
  const selectedLogDate = route.logDate || getTodayString()

  const navigate = useCallback((next: AppRoute, options?: { replace?: boolean }) => {
    const targetPath = routeToPath(next)
    setRoute(next)
    if (window.location.pathname !== targetPath || window.location.search !== '') {
      if (options?.replace) {
        window.history.replaceState({}, '', targetPath)
      } else {
        window.history.pushState({}, '', targetPath)
      }
    }
  }, [])

  useEffect(() => {
    function handlePopState() {
      setRoute(parseRouteFromPath(window.location.pathname))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (user && activeTab === 'admin' && user.role !== 'admin') {
      navigate({ tab: 'logs', planId: null }, { replace: true })
    }
  }, [user, activeTab, navigate])

  const currentSpace = useMemo(
    () => spaces.find((s) => s.id === currentSpaceId) || spaces[0] || null,
    [spaces, currentSpaceId]
  )

  const refreshDishCount = useCallback(async () => {
    try {
      const res = await api.listDishes()
      // Only home-cooked dishes can be auto-planned.
      setDishCount((res.dishes || []).filter((d) => !isTakeout(d)).length)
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
      window.history.replaceState({}, '', window.location.pathname || '/')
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
    if (route.planId !== null) {
      navigate({ tab: 'planner', planId: null }, { replace: true })
    }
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
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 text-stone-400 text-sm">
        <img src="/brand/logo.webp" alt="MealCraft" className="w-12 h-12 rounded-2xl shadow-sm animate-pulse" />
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
      onSelectTab={(tab) => navigate({ tab, planId: null })}
      onSwitchSpace={handleSwitchSpace}
      onLogout={handleLogout}
    >
      {banner && (
        <div className="mb-5">
          <Callout tone="info">{banner}</Callout>
        </div>
      )}

      {activeTab === 'logs' && (
        <MealLogPage
          currentSpace={currentSpace}
          currentUser={user}
          view={route.logView || 'day'}
          selectedDate={selectedLogDate}
          onChangeDate={(date, options) => navigate({ tab: 'logs', planId: null, logDate: date }, options)}
          onChangeView={(view) =>
            navigate({ tab: 'logs', planId: null, logDate: view === 'day' ? route.logDate : null, logView: view })
          }
        />
      )}
      {activeTab === 'planner' && (
        <PlannerPage
          currentSpace={currentSpace}
          dishCount={dishCount}
          selectedPlanId={selectedPlanId}
          onSelectPlan={(planId, options) => navigate({ tab: 'planner', planId }, options)}
          onGoToDishes={() => navigate({ tab: 'dishes', planId: null })}
          onPlansChanged={() => {
            void loadSpaces()
          }}
        />
      )}
      {activeTab === 'dishes' && (
        <DishesPage
          currentSpace={currentSpace}
          onOpenDay={(date) => navigate({ tab: 'logs', planId: null, logDate: date })}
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
            navigate({ tab: 'planner', planId: null })
          }}
        />
      )}
      {activeTab === 'notifications' && (
        <MailPoliciesPage user={user} currentSpace={currentSpace} onUserUpdated={setUser} />
      )}
      {activeTab === 'admin' && user.role === 'admin' && <AdminPage currentUser={user} />}
    </Layout>
  )
}
