import type {
  AuthStatus,
  Dish,
  IngredientSuggestion,
  InviteCode,
  MealPlan,
  MealType,
  PlanItem,
  SlotConfig,
  SystemSettings,
  User,
  UserRole,
} from '../types'

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `请求失败 (${res.status})`)
  }
  return data as T
}

export const api = {
  // Auth
  authStatus: () => request<AuthStatus>('/api/auth/status'),
  me: () => request<{ user: User }>('/api/auth/me'),
  login: (username: string, password: string) =>
    request<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  register: (payload: {
    username: string
    display_name: string
    password: string
    invite_code?: string
  }) =>
    request<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (old_password: string, new_password: string) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ old_password, new_password }),
    }),

  // Admin
  adminGetSettings: () => request<SystemSettings>('/api/admin/settings'),
  adminUpdateSettings: (settings: SystemSettings) =>
    request<SystemSettings>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  adminListUsers: () => request<{ users: User[] }>('/api/admin/users'),
  adminCreateUser: (payload: {
    username: string
    display_name: string
    password: string
    role: UserRole
  }) =>
    request<{ user: User }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateUser: (
    id: number,
    payload: {
      display_name?: string
      role?: UserRole
      disabled?: boolean
      password?: string
    }
  ) =>
    request<{ user: User }>(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminDeleteUser: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/users/${id}`, { method: 'DELETE' }),
  adminListInvites: () => request<{ invites: InviteCode[] }>('/api/admin/invites'),
  adminCreateInvite: (payload: {
    note: string
    max_uses: number
    expires_in_days: number
  }) =>
    request<{ invite: InviteCode }>('/api/admin/invites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminRevokeInvite: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/invites/${id}/revoke`, { method: 'POST' }),
  adminDeleteInvite: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/invites/${id}`, { method: 'DELETE' }),

  // Dishes
  listDishes: () => request<{ dishes: Dish[] }>('/api/dishes'),
  createDish: (dish: Omit<Dish, 'id' | 'user_id' | 'created_at' | 'updated_at'>) =>
    request<{ dish: Dish }>('/api/dishes', {
      method: 'POST',
      body: JSON.stringify(dish),
    }),
  updateDish: (id: number, dish: Omit<Dish, 'id' | 'user_id' | 'created_at' | 'updated_at'>) =>
    request<{ dish: Dish }>(`/api/dishes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(dish),
    }),
  deleteDish: (id: number) =>
    request<{ ok: boolean }>(`/api/dishes/${id}`, { method: 'DELETE' }),
  seedSampleDishes: () =>
    request<{ added: number; dishes: Dish[] }>('/api/dishes/seed-samples', { method: 'POST' }),
  ingredientSuggestions: () =>
    request<{ suggestions: IngredientSuggestion[] }>('/api/dishes/ingredients/suggestions'),

  // Plans
  listPlans: () => request<{ plans: MealPlan[] }>('/api/plans'),
  getPlan: (id: number) => request<{ plan: MealPlan }>(`/api/plans/${id}`),
  createPlan: (payload: { title: string; start_date?: string; slots: SlotConfig[] }) =>
    request<{ plan: MealPlan }>('/api/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlan: (
    id: number,
    payload: { title?: string; slots?: SlotConfig[]; items: PlanItem[] }
  ) =>
    request<{ plan: MealPlan }>(`/api/plans/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  regeneratePlan: (id: number, slot?: { day_of_week: number; meal_type: MealType }) =>
    request<{ plan: MealPlan }>(`/api/plans/${id}/regenerate`, {
      method: 'POST',
      body: JSON.stringify(slot || {}),
    }),
  confirmPlan: (id: number) =>
    request<{ plan: MealPlan }>(`/api/plans/${id}/confirm`, { method: 'POST' }),
  reopenPlan: (id: number) =>
    request<{ plan: MealPlan }>(`/api/plans/${id}/reopen`, { method: 'POST' }),
  toggleGroceryCheck: (planId: number, key: string, checked: boolean) =>
    request<{ ok: boolean }>(`/api/plans/${planId}/groceries/check`, {
      method: 'PUT',
      body: JSON.stringify({ key, checked }),
    }),
  deletePlan: (id: number) =>
    request<{ ok: boolean }>(`/api/plans/${id}`, { method: 'DELETE' }),
}
