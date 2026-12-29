export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type IngredientKind = 'ingredient' | 'seasoning'
export type UserRole = 'admin' | 'user'
export type SpaceKind = 'global' | 'personal' | 'custom'
export type SpaceRole = 'owner' | 'editor' | 'viewer'

export interface User {
  id: number
  username: string
  display_name: string
  email?: string
  role: UserRole
  disabled: boolean
  last_space_id?: number
  created_at: string
  updated_at: string
}

export interface UserSummary {
  id: number
  username: string
  display_name: string
}

export interface Space {
  id: number
  name: string
  kind: SpaceKind
  description: string
  owner_id: number
  is_default: boolean
  my_role: SpaceRole
  member_count: number
  dish_count: number
  plan_count: number
  created_at: string
  updated_at: string
}

export interface SpaceMember {
  space_id: number
  user_id: number
  username: string
  display_name: string
  role: SpaceRole
  joined_at: string
}

export interface SpaceInvitation {
  id: number
  space_id: number
  space_name?: string
  space_kind?: SpaceKind
  invited_by: number
  invited_by_name?: string
  invitee_user_id?: number
  invitee_name?: string
  invitee_username?: string
  code?: string
  role: 'editor' | 'viewer'
  status: 'pending' | 'accepted' | 'declined' | 'revoked'
  max_uses: number
  used_count: number
  expires_at?: string
  created_at: string
}

export interface AuthStatus {
  has_admin: boolean
  allow_registration: boolean
  allow_invite_registration: boolean
}

export interface SystemSettings {
  allow_registration: boolean
  allow_invite_registration: boolean
}

export type SMTPEncryption = 'ssl' | 'starttls' | 'none'

export interface SMTPConfig {
  enabled: boolean
  host: string
  port: number
  encryption: SMTPEncryption
  username: string
  has_password: boolean
  from_email: string
  from_name: string
  site_url: string
}

export interface S3Config {
  enabled: boolean
  endpoint: string
  region: string
  bucket: string
  access_key: string
  has_secret_key: boolean
  key_prefix: string
  cdn_url: string
  path_style: boolean
}

export interface InviteCode {
  id: number
  code: string
  note: string
  created_by: number
  max_uses: number
  used_count: number
  expires_at?: string
  revoked: boolean
  created_at: string
}

export interface DishIngredient {
  id?: number
  dish_id?: number
  name: string
  kind: IngredientKind
  quantity: number
  unit: string
  note?: string
}

/** Where a dish comes from. Independent from category; takeout dishes carry no ingredients. */
export type DishSource = 'homemade' | 'takeout'

export const DISH_SOURCE_LABELS: Record<DishSource, string> = {
  homemade: '自己做',
  takeout: '外卖',
}

export function isTakeout(d: { source?: DishSource }): boolean {
  return d.source === 'takeout'
}

export interface Dish {
  id: number
  user_id: number
  space_id?: number
  name: string
  category: string
  meal_types: MealType[]
  source: DishSource
  /** Restaurant name, takeout only. */
  shop: string
  notes: string
  image_url?: string
  ingredients: DishIngredient[]
  created_at: string
  updated_at: string
}

export interface MealLog {
  id: number
  space_id: number
  user_id: number
  author_name?: string
  /** User who last edited the log; 0 for legacy rows. */
  updated_by?: number
  updater_name?: string
  log_date: string // YYYY-MM-DD
  meal_type: MealType
  title: string
  dish_ids: number[]
  notes: string
  images: string[]
  eaten_at?: string // HH:MM
  /** How eaten_at was set; '' for legacy rows. Manual times are never auto-overwritten. */
  eaten_at_source?: EatenAtSource
  /** Members who ate this meal: one = personal, several/all = shared family meal. Empty for legacy rows. */
  diner_ids: number[]
  diners: MealLogDiner[]
  created_at: string
  updated_at: string
}

export type EatenAtSource = '' | 'auto' | 'photo' | 'manual'

export interface MealLogDiner {
  user_id: number
  name: string
}

/** Fields the client sends when creating or editing a meal log. Omit diner_ids to keep / default them. */
export type MealLogInput = Omit<
  MealLog,
  | 'id'
  | 'space_id'
  | 'user_id'
  | 'author_name'
  | 'updated_by'
  | 'updater_name'
  | 'created_at'
  | 'updated_at'
  | 'diners'
  | 'diner_ids'
> & { diner_ids?: number[] }

/** One dish of a meal log: an existing library dish, or a new one to create. */
export type MealLogDishItem =
  | { dish_id: number }
  | { dish: Omit<Dish, 'id' | 'user_id' | 'space_id' | 'created_at' | 'updated_at'> }

/** How often a library dish shows up in meal logs. */
export interface DishEaten {
  count: number
  last_date: string // YYYY-MM-DD
}

/** Meals by source. Takeout = at least one takeout dish; unlinked = no library dish, source unknown. */
export interface SourceCounts {
  homemade: number
  takeout: number
  unlinked: number
}

export interface DishStat {
  dish_id: number
  name: string
  category: string
  source: DishSource
  shop: string
  image_url?: string
  count: number
  last_date: string
}

export interface MealStats extends SourceCounts {
  logs: number
  photos: number
  /** Only days with logs, oldest first. */
  daily: (SourceCounts & { date: string })[]
  meals: { meal_type: MealType; count: number; takeout: number }[]
  /** Most eaten first. */
  dishes: DishStat[]
  /** Most ordered first; shop is '' when not filled in. */
  shops: { shop: string; count: number; last_date: string }[]
}

export interface IngredientSuggestion {
  name: string
  kind: IngredientKind
  unit: string
}

export interface IngredientOption {
  id: number
  space_id: number
  name: string
  kind: IngredientKind
  unit: string
  usage_count: number
}

export interface UnitOption {
  id: number
  space_id: number
  name: string
  builtin: boolean
}

export interface SlotConfig {
  day_of_week: number // 1=Mon ... 7=Sun
  meal_type: MealType
  dish_count: number
}

export interface PlanItem {
  id?: number
  plan_id?: number
  day_of_week: number
  meal_type: MealType
  dish_id: number
  dish_name: string
  category: string
  source?: DishSource
  shop?: string
  servings: number
  position: number
  ingredients?: DishIngredient[]
}

export interface GrocerySource {
  dish_name: string
  day_of_week: number
  meal_type: MealType
  quantity: number
  unit: string
}

export interface GroceryUnitTotal {
  quantity: number
  unit: string
}

export interface GroceryItem {
  key: string
  name: string
  kind: IngredientKind
  totals: GroceryUnitTotal[]
  checked: boolean
  sources: GrocerySource[]
}

export interface MealPlan {
  id: number
  user_id: number
  space_id?: number
  title: string
  start_date?: string
  status: 'draft' | 'confirmed'
  slots: SlotConfig[]
  items: PlanItem[]
  groceries?: GroceryItem[]
  confirmed_at?: string
  created_at: string
  updated_at: string
}

export const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
}

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
}

export const ALL_MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

export const DISH_CATEGORIES = [
  '荤菜',
  '素菜',
  '半荤半素',
  '汤羹',
  '主食',
  '凉菜',
  '早餐',
  '其他',
]

export const COMMON_UNITS = [
  '个',
  'g',
  'kg',
  'ml',
  'L',
  '勺',
  '瓣',
  '根',
  '片',
  '块',
  '盒',
  '条',
  '把',
  '适量',
]

export const SPACE_ROLE_LABELS: Record<SpaceRole, string> = {
  owner: '创建者',
  editor: '参与',
  viewer: '旁观',
}

export const SPACE_KIND_LABELS: Record<SpaceKind, string> = {
  global: '全局家庭',
  personal: '默认空间',
  custom: '自定义空间',
}

export function canEditSpace(space: Space | null | undefined): boolean {
  if (!space) return false
  return space.my_role === 'owner' || space.my_role === 'editor'
}

export function formatQty(q: number, unit: string): string {
  if (!q || q <= 0) return unit || '适量'
  const clean = Number.isInteger(q) ? String(q) : String(Number(q.toFixed(2)))
  return `${clean} ${unit}`
}

// ---------- Scheduled mail policies & audit log ----------
export type MailPolicyKind = 'weekly_summary' | 'plan_notice'
export type MailKind = MailPolicyKind | 'plan_share' | 'invite' | 'test'
export type MailRecipientMode = 'all' | 'selected'
export type MailStatus = 'success' | 'failed' | 'skipped'

export interface MailPolicy {
  id: number
  space_id: number
  kind: MailPolicyKind
  enabled: boolean
  weekday: number // 1=Mon ... 7=Sun
  send_time: string // HH:MM
  recipient_mode: MailRecipientMode
  recipient_user_ids: number[]
  extra_emails: string[]
  last_run_at?: string
  last_status?: MailStatus | ''
  last_error?: string
  next_run_at?: string
  updated_at: string
}

export interface MailRecipientCandidate {
  user_id: number
  username: string
  display_name: string
  role: SpaceRole
  has_email: boolean
  email_masked?: string
  disabled: boolean
}

export interface MailLog {
  id: number
  space_id: number
  space_name?: string
  policy_id?: number
  plan_id?: number
  kind: MailKind
  trigger: 'schedule' | 'manual'
  status: MailStatus
  subject: string
  recipients: string[]
  error?: string
  attempt: number
  duration_ms: number
  triggered_by?: number
  triggered_by_name?: string
  created_at: string
}

export const MAIL_KIND_LABELS: Record<MailKind, string> = {
  weekly_summary: '每周餐饮总结',
  plan_notice: '菜谱通知',
  plan_share: '菜谱分享',
  invite: '注册邀请',
  test: 'SMTP 测试',
}

export const MAIL_STATUS_LABELS: Record<MailStatus, string> = {
  success: '成功',
  failed: '失败',
  skipped: '已跳过',
}

export const WEEKDAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']
