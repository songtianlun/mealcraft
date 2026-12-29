import type {
  AuthStatus,
  Dish,
  DishEaten,
  IngredientKind,
  IngredientOption,
  IngredientSuggestion,
  InviteCode,
  MailLog,
  MailPolicy,
  MailRecipientCandidate,
  MailRecipientMode,
  MealLog,
  MealStats,
  MealLogDishItem,
  MealLogInput,
  MealPlan,
  MealType,
  PlanItem,
  S3Config,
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
      email?: string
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
  /** `eaten` maps dish id -> how often it was eaten; dishes never eaten are absent. */
  listDishes: () => request<{ dishes: Dish[]; eaten?: Record<number, DishEaten> }>('/api/dishes'),
  /** A dish plus every meal it was part of, newest first. */
  getDish: (id: number) => request<{ dish: Dish; logs: MealLog[] }>(`/api/dishes/${id}`),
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

  // S3 & Image Uploads
  uploadStatus: () => request<{ enabled: boolean }>('/api/uploads/status'),
  adminGetS3: () => request<{ s3: S3Config }>('/api/admin/s3'),
  adminUpdateS3: (payload: {
    enabled: boolean
    endpoint: string
    region: string
    bucket: string
    access_key: string
    secret_key?: string
    clear_secret_key?: boolean
    key_prefix: string
    cdn_url: string
    path_style: boolean
  }) =>
    request<{ s3: S3Config }>('/api/admin/s3', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminTestS3: (payload?: {
    s3?: {
      enabled: boolean
      endpoint: string
      region: string
      bucket: string
      access_key: string
      secret_key?: string
      key_prefix: string
      cdn_url: string
      path_style: boolean
    }
  }) =>
    request<{ ok: boolean }>('/api/admin/s3/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  uploadImage: async (
    file: File | Blob,
    scope: 'dishes' | 'logs',
    filename = 'photo.jpg'
  ): Promise<{ key: string; url: string; content_type: string; size: number }> => {
    const form = new FormData()
    form.append('scope', scope)
    form.append('file', file, file instanceof File ? file.name : filename)
    const headers: Record<string, string> = {}
    if (activeSpaceIdHeader && activeSpaceIdHeader > 0) {
      headers['X-Space-Id'] = String(activeSpaceIdHeader)
    }
    const res = await fetch('/api/uploads/image', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new ApiError(res.status, data.error || `上传失败 (${res.status})`)
    }
    return data
  },

  // Daily Meal Logs
  listMealLogs: (params?: {
    date?: string
    from?: string
    to?: string
    count_from?: string
    count_to?: string
    with_earliest?: boolean
  }) => {
    const qs = new URLSearchParams()
    if (params?.date) qs.set('date', params.date)
    if (params?.from) qs.set('from', params.from)
    if (params?.to) qs.set('to', params.to)
    if (params?.count_from) qs.set('count_from', params.count_from)
    if (params?.count_to) qs.set('count_to', params.count_to)
    if (params?.with_earliest) qs.set('with_earliest', '1')
    const q = qs.toString()
    return request<{ logs: MealLog[]; counts?: Record<string, number>; earliest?: string }>(
      `/api/meal-logs${q ? `?${q}` : ''}`
    )
  },
  mealStats: (params: { from?: string; to?: string; diner?: number }) => {
    const sp = new URLSearchParams()
    if (params.from) sp.set('from', params.from)
    if (params.to) sp.set('to', params.to)
    if (params.diner) sp.set('diner', String(params.diner))
    return request<{ stats: MealStats }>(`/api/meal-logs/stats?${sp}`)
  },
  createMealLog: (
    payload: MealLogInput
  ) =>
    request<{ log: MealLog }>('/api/meal-logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMealLog: (
    id: number,
    payload: MealLogInput
  ) =>
    request<{ log: MealLog }>(`/api/meal-logs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  /** Replace a log's dishes: link library dishes and/or create new ones, all or nothing. */
  setMealLogDishes: (id: number, payload: { items: MealLogDishItem[]; title: string; notes: string }) =>
    request<{ log: MealLog; dishes: Dish[] }>(`/api/meal-logs/${id}/dishes`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteMealLog: (id: number) =>
    request<{ ok: boolean }>(`/api/meal-logs/${id}`, { method: 'DELETE' }),

  // Notification email & scheduled mail policies
  updateMyEmail: (email: string) =>
    request<{ user: User }>('/api/auth/email', {
      method: 'PUT',
      body: JSON.stringify({ email }),
    }),
  listMailPolicies: () =>
    request<{
      policies: MailPolicy[]
      candidates: MailRecipientCandidate[]
      mail_enabled: boolean
      timezone: string
      can_edit: boolean
    }>('/api/mail-policies'),
  updateMailPolicy: (
    id: number,
    payload: {
      enabled?: boolean
      weekday?: number
      send_time?: string
      recipient_mode?: MailRecipientMode
      recipient_user_ids?: number[]
      extra_emails?: string[]
    }
  ) =>
    request<{ policy: MailPolicy }>(`/api/mail-policies/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  runMailPolicy: (id: number, plan_id?: number) =>
    request<{ logs: MailLog[]; sent: number; failed: number; skipped: number }>(
      `/api/mail-policies/${id}/run`,
      { method: 'POST', body: JSON.stringify(plan_id ? { plan_id } : {}) }
    ),
  listMailLogs: (params: { kind?: string; status?: string; limit?: number; offset?: number } = {}) =>
    request<{ logs: MailLog[]; total: number }>(`/api/mail-logs?${toQuery(params)}`),
  adminListMailLogs: (
    params: { kind?: string; status?: string; space_id?: number; limit?: number; offset?: number } = {}
  ) => request<{ logs: MailLog[]; total: number }>(`/api/admin/mail-logs?${toQuery(params)}`),
}

function toQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 0) q.set(k, String(v))
  }
  return q.toString()
}
