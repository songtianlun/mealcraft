import type {
  AuthStatus,
  Dish,
  IngredientKind,
  IngredientOption,
  IngredientSuggestion,
  InviteCode,
  MealPlan,
  MealType,
  PlanItem,
  SMTPConfig,
  SMTPEncryption,
  SlotConfig,
  Space,
  SpaceInvitation,
  SpaceMember,
  SystemSettings,
  UnitOption,
  User,
  UserRole,
  UserSummary,
} from '../types'

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let activeSpaceIdHeader: number | null = null

export function setActiveSpaceId(spaceId: number | null) {
  activeSpaceIdHeader = spaceId
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const extraHeaders: Record<string, string> = {}
  if (activeSpaceIdHeader && activeSpaceIdHeader > 0) {
    extraHeaders['X-Space-Id'] = String(activeSpaceIdHeader)
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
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

  // Spaces & Family Management
  listSpaces: () =>
    request<{
      spaces: Space[]
      current_space_id: number
      pending_invitations: SpaceInvitation[]
    }>('/api/spaces'),
  setCurrentSpace: (space_id: number) =>
    request<{ current_space_id: number; space: Space }>('/api/spaces/current', {
      method: 'PUT',
      body: JSON.stringify({ space_id }),
    }),
  createSpace: (payload: { name: string; description?: string; switch?: boolean }) =>
    request<{ space: Space }>('/api/spaces', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getSpace: (id: number) =>
    request<{ space: Space; members: SpaceMember[]; invitations: SpaceInvitation[] }>(
      `/api/spaces/${id}`
    ),
  updateSpace: (id: number, payload: { name: string; description: string }) =>
    request<{ space: Space }>(`/api/spaces/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSpace: (id: number) =>
    request<{ ok: boolean }>(`/api/spaces/${id}`, { method: 'DELETE' }),
  searchSpaceCandidates: (q = '') =>
    request<{ users: UserSummary[] }>(`/api/spaces/candidates?q=${encodeURIComponent(q)}`),
  createSpaceInvitation: (
    spaceId: number,
    payload: {
      type: 'user' | 'link'
      username?: string
      role: 'editor' | 'viewer'
      max_uses?: number
      expires_in_days?: number
    }
  ) =>
    request<{ invitation: SpaceInvitation }>(`/api/spaces/${spaceId}/invitations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeSpaceInvitation: (spaceId: number, invId: number) =>
    request<{ ok: boolean }>(`/api/spaces/${spaceId}/invitations/${invId}`, { method: 'DELETE' }),
  acceptSpaceInvitation: (invId: number) =>
    request<{ space: Space; current_space_id: number }>(
      `/api/spaces/invitations/${invId}/accept`,
      { method: 'POST' }
    ),
  declineSpaceInvitation: (invId: number) =>
    request<{ ok: boolean }>(`/api/spaces/invitations/${invId}/decline`, { method: 'POST' }),
  joinSpaceByCode: (code: string) =>
    request<{ space: Space; current_space_id: number }>('/api/spaces/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  updateSpaceMember: (spaceId: number, userId: number, role: 'editor' | 'viewer') =>
    request<{ ok: boolean }>(`/api/spaces/${spaceId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeSpaceMember: (spaceId: number, userId: number) =>
    request<{ ok: boolean }>(`/api/spaces/${spaceId}/members/${userId}`, {
      method: 'DELETE',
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
  adminSendInviteEmail: (payload: {
    email: string
    note?: string
    expires_in_days?: number
    invite_id?: number
  }) =>
    request<{ ok: boolean; email: string; invite: InviteCode }>('/api/admin/invites/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminRevokeInvite: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/invites/${id}/revoke`, { method: 'POST' }),
  adminDeleteInvite: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/invites/${id}`, { method: 'DELETE' }),

  // Mail & SMTP
  mailStatus: () => request<{ enabled: boolean }>('/api/mail/status'),
  adminGetSMTP: () => request<{ smtp: SMTPConfig }>('/api/admin/smtp'),
  adminUpdateSMTP: (payload: {
    enabled: boolean
    host: string
    port: number
    encryption: SMTPEncryption
    username: string
    password?: string
    clear_password?: boolean
    from_email: string
    from_name: string
    site_url: string
  }) =>
    request<{ smtp: SMTPConfig }>('/api/admin/smtp', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminTestSMTP: (payload: {
    to: string
    smtp?: {
      enabled: boolean
      host: string
      port: number
      encryption: SMTPEncryption
      username: string
      password?: string
      from_email: string
      from_name: string
      site_url: string
    }
  }) =>
    request<{ ok: boolean; to: string }>('/api/admin/smtp/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Units
  listUnits: () => request<{ units: UnitOption[] }>('/api/units'),
  createUnit: (name: string) =>
    request<{ unit: UnitOption; created: boolean }>('/api/units', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteUnit: (id: number) =>
    request<{ ok: boolean }>(`/api/units/${id}`, { method: 'DELETE' }),

  // Ingredients catalog
  listIngredients: () => request<{ ingredients: IngredientOption[] }>('/api/ingredients'),
  createIngredient: (payload: { name: string; kind: IngredientKind; unit: string }) =>
    request<{ ingredient: IngredientOption; created: boolean }>('/api/ingredients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteIngredient: (id: number) =>
    request<{ ok: boolean }>(`/api/ingredients/${id}`, { method: 'DELETE' }),

  // Dishes
  listDishes: () => request<{ dishes: Dish[] }>('/api/dishes'),
  createDish: (dish: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'>) =>
    request<{ dish: Dish }>('/api/dishes', {
      method: 'POST',
      body: JSON.stringify(dish),
    }),
  updateDish: (
    id: number,
    dish: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'>
  ) =>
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
  sharePlanEmail: (
    planId: number,
    payload: {
      email: string
      note?: string
      include_groceries: boolean
      include_seasonings: boolean
    }
  ) =>
    request<{ ok: boolean; sent_count: number; recipients: string[] }>(
      `/api/plans/${planId}/share-email`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  deletePlan: (id: number) =>
    request<{ ok: boolean }>(`/api/plans/${id}`, { method: 'DELETE' }),
}
