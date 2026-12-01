import { useEffect, useState } from 'react'
import { api } from './api/client'
import { Layout, type NavTab } from './components/Layout'
import { AdminPage } from './pages/AdminPage'
import { AuthPage } from './pages/AuthPage'
import { DishesPage } from './pages/DishesPage'
import { PlannerPage } from './pages/PlannerPage'
import type { AuthStatus, User } from './types'

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)
  const [activeTab, setActiveTab] = useState<NavTab>('planner')
  const [dishCount, setDishCount] = useState<number>(0)

  async function refreshDishCount() {
    try {
      const res = await api.listDishes()
      setDishCount(res.dishes?.length || 0)
    } catch {
      // ignore
    }
  }

  async function bootstrap() {
    setChecking(true)
    try {
      const st = await api.authStatus()
      setAuthStatus(st)
      try {
        const me = await api.me()
        setUser(me.user)
        await refreshDishCount()
      } catch {
        setUser(null)
      }
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    void bootstrap()
  }, [])

  async function handleLogout() {
    await api.logout()
    setUser(null)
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
          await refreshDishCount()
        }}
      />
    )
  }

  return (
    <Layout
      user={user}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onLogout={handleLogout}
    >
      {activeTab === 'planner' && (
        <PlannerPage
          dishCount={dishCount}
          onGoToDishes={() => setActiveTab('dishes')}
        />
      )}
      {activeTab === 'dishes' && <DishesPage onDishesChanged={refreshDishCount} />}
      {activeTab === 'admin' && user.role === 'admin' && <AdminPage currentUser={user} />}
    </Layout>
  )
}
