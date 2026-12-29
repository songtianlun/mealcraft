package model

import "time"

// User roles.
const (
	RoleAdmin = "admin"
	RoleUser  = "user"
)

// Space kinds.
const (
	SpaceKindGlobal   = "global"
	SpaceKindPersonal = "personal"
	SpaceKindCustom   = "custom"
)

// Space member roles.
const (
	SpaceRoleOwner  = "owner"
	SpaceRoleEditor = "editor" // 参与（可修改菜品和菜单）
	SpaceRoleViewer = "viewer" // 旁观（只读）
)

// Space invitation statuses.
const (
	SpaceInvitePending  = "pending"
	SpaceInviteAccepted = "accepted"
	SpaceInviteDeclined = "declined"
	SpaceInviteRevoked  = "revoked"
)

// Ingredient kinds.
const (
	KindIngredient = "ingredient"
	KindSeasoning  = "seasoning"
)

// Dish sources. The source is independent from the category: a takeout dish still is 荤菜, 主食...
const (
	DishSourceHomemade = "homemade"
	DishSourceTakeout  = "takeout"
)

// Meal types.
const (
	MealBreakfast = "breakfast"
	MealLunch     = "lunch"
	MealDinner    = "dinner"
	MealSnack     = "snack"
)

// Plan statuses.
const (
	PlanDraft     = "draft"
	PlanConfirmed = "confirmed"
)

// ValidMeals returns the canonical ordered list of meal types.
var ValidMeals = []string{MealBreakfast, MealLunch, MealDinner, MealSnack}

// CanEditSpace returns true if the role can modify dishes and meal plans inside a space.
func CanEditSpace(role string) bool {
	return role == SpaceRoleOwner || role == SpaceRoleEditor
}

// User represents a registered account.
type User struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username"`
	DisplayName  string    `json:"display_name"`
	Email        string    `json:"email"`
	PasswordHash string    `json:"-"`
	Role         string    `json:"role"`
	Disabled     bool      `json:"disabled"`
	LastSpaceID  int64     `json:"last_space_id,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// UserSummary exposes minimal non-sensitive user fields for space invitation lookup.
type UserSummary struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
}

// Space represents a global, personal default, or custom family meal-planning space.
type Space struct {
	ID          int64     `json:"id"`
	Name        string    `json:"name"`
	Kind        string    `json:"kind"` // global | personal | custom
	Description string    `json:"description"`
	OwnerID     int64     `json:"owner_id"`
	IsDefault   bool      `json:"is_default"`
	MyRole      string    `json:"my_role"` // owner | editor | viewer
	MemberCount int       `json:"member_count"`
	DishCount   int       `json:"dish_count"`
	PlanCount   int       `json:"plan_count"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// SpaceMember represents a user's membership and role inside a space.
type SpaceMember struct {
	SpaceID     int64     `json:"space_id"`
	UserID      int64     `json:"user_id"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
	Role        string    `json:"role"` // owner | editor | viewer
	JoinedAt    time.Time `json:"joined_at"`
}

// SpaceInvitation represents either a direct user invite or a shareable link/code invite to a space.
type SpaceInvitation struct {
	ID            int64      `json:"id"`
	SpaceID       int64      `json:"space_id"`
	SpaceName     string     `json:"space_name,omitempty"`
	SpaceKind     string     `json:"space_kind,omitempty"`
	InvitedBy     int64      `json:"invited_by"`
	InvitedByName string     `json:"invited_by_name,omitempty"`
	InviteeUserID *int64     `json:"invitee_user_id,omitempty"`
	InviteeName   string     `json:"invitee_name,omitempty"`
	InviteeUser   string     `json:"invitee_username,omitempty"`
	Code          string     `json:"code,omitempty"`
	Role          string     `json:"role"`   // editor | viewer
	Status        string     `json:"status"` // pending | accepted | declined | revoked
	MaxUses       int        `json:"max_uses"`
	UsedCount     int        `json:"used_count"`
	ExpiresAt     *time.Time `json:"expires_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

// SystemSettings stores admin-controlled registration policy.
type SystemSettings struct {
	AllowRegistration       bool `json:"allow_registration"`
	AllowInviteRegistration bool `json:"allow_invite_registration"`
}

// SMTPConfig holds full SMTP credentials and server settings (internal/storage use).
type SMTPConfig struct {
	Enabled    bool   `json:"enabled"`
	Host       string `json:"host"`
	Port       int    `json:"port"`
	Encryption string `json:"encryption"` // ssl | starttls | none
	Username   string `json:"username"`
	Password   string `json:"password,omitempty"`
	FromEmail  string `json:"from_email"`
	FromName   string `json:"from_name"`
	SiteURL    string `json:"site_url"`
}

// SMTPConfigView is the safe admin API representation of SMTPConfig (never exposes Password).
type SMTPConfigView struct {
	Enabled     bool   `json:"enabled"`
	Host        string `json:"host"`
	Port        int    `json:"port"`
	Encryption  string `json:"encryption"`
	Username    string `json:"username"`
	HasPassword bool   `json:"has_password"`
	FromEmail   string `json:"from_email"`
	FromName    string `json:"from_name"`
	SiteURL     string `json:"site_url"`
}

// S3Config holds full S3-compatible object storage + CDN settings (internal/storage use).
type S3Config struct {
	Enabled   bool   `json:"enabled"`
	Endpoint  string `json:"endpoint"`
	Region    string `json:"region"`
	Bucket    string `json:"bucket"`
	AccessKey string `json:"access_key"`
	SecretKey string `json:"secret_key,omitempty"`
	KeyPrefix string `json:"key_prefix"`
	CDNURL    string `json:"cdn_url"`
	PathStyle bool   `json:"path_style"`
}

// S3ConfigView is the safe admin API representation of S3Config (never exposes SecretKey).
type S3ConfigView struct {
	Enabled      bool   `json:"enabled"`
	Endpoint     string `json:"endpoint"`
	Region       string `json:"region"`
	Bucket       string `json:"bucket"`
	AccessKey    string `json:"access_key"`
	HasSecretKey bool   `json:"has_secret_key"`
	KeyPrefix    string `json:"key_prefix"`
	CDNURL       string `json:"cdn_url"`
	PathStyle    bool   `json:"path_style"`
}

// AuthStatus describes public auth capabilities for the login/register screen.
type AuthStatus struct {
	HasAdmin                bool `json:"has_admin"`
	AllowRegistration       bool `json:"allow_registration"`
	AllowInviteRegistration bool `json:"allow_invite_registration"`
}

// InviteCode represents an admin-issued registration invite.
type InviteCode struct {
	ID        int64      `json:"id"`
	Code      string     `json:"code"`
	Note      string     `json:"note"`
	CreatedBy int64      `json:"created_by"`
	MaxUses   int        `json:"max_uses"` // 0 = unlimited
	UsedCount int        `json:"used_count"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
	Revoked   bool       `json:"revoked"`
	CreatedAt time.Time  `json:"created_at"`
}

// DishIngredient is one ingredient or seasoning entry belonging to a dish.
type DishIngredient struct {
	ID       int64   `json:"id,omitempty"`
	DishID   int64   `json:"dish_id,omitempty"`
	Name     string  `json:"name"`
	Kind     string  `json:"kind"` // ingredient | seasoning
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
	Note     string  `json:"note,omitempty"`
}

// Dish represents a recipe/dish inside a space.
type Dish struct {
	ID          int64            `json:"id"`
	UserID      int64            `json:"user_id"`
	SpaceID     int64            `json:"space_id"`
	Name        string           `json:"name"`
	Category    string           `json:"category"`   // 荤菜, 素菜, 半荤半素, 汤羹, 主食, 凉菜, 早餐, 其他
	MealTypes   []string         `json:"meal_types"` // breakfast, lunch, dinner, snack
	Source      string           `json:"source"`     // homemade | takeout
	Shop        string           `json:"shop"`       // takeout only: restaurant name
	Notes       string           `json:"notes"`
	ImageURL    string           `json:"image_url,omitempty"`
	Ingredients []DishIngredient `json:"ingredients"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
}

// MealLog represents one daily dining record (e.g. today's breakfast/lunch/dinner/snack) with optional photos.
type MealLog struct {
	ID         int64  `json:"id"`
	SpaceID    int64  `json:"space_id"`
	UserID     int64  `json:"user_id"`
	AuthorName string `json:"author_name,omitempty"`
	// UpdatedBy is the user who last modified the log (0 when unknown, e.g. legacy rows).
	UpdatedBy   int64    `json:"updated_by"`
	UpdaterName string   `json:"updater_name,omitempty"`
	LogDate     string   `json:"log_date"`  // YYYY-MM-DD
	MealType    string   `json:"meal_type"` // breakfast | lunch | dinner | snack
	Title       string   `json:"title"`
	DishIDs     []int64  `json:"dish_ids"`
	Notes       string   `json:"notes"`
	Images      []string `json:"images"`
	EatenAt     string   `json:"eaten_at,omitempty"` // optional HH:MM
	// EatenAtSource tells how EatenAt was set: auto (default "now"), photo (from EXIF) or
	// manual (picked by a person). Clients must not overwrite manual times automatically.
	EatenAtSource string `json:"eaten_at_source"`
	// DinerIDs lists the space members who shared this meal. One id means a personal meal,
	// several (or every member) means a shared family meal. Empty only for legacy rows.
	DinerIDs  []int64        `json:"diner_ids"`
	Diners    []MealLogDiner `json:"diners"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
}

// MealLogDishItem is one dish of a meal log: either an existing library dish (DishID)
// or a new one to add to the library (Dish).
type MealLogDishItem struct {
	DishID int64 `json:"dish_id,omitempty"`
	Dish   *Dish `json:"dish,omitempty"`
}

// MealLogDishesInput replaces the dishes of a meal log. A nil Title or Notes keeps the stored text.
type MealLogDishesInput struct {
	Items []MealLogDishItem `json:"items"`
	Title *string           `json:"title"`
	Notes *string           `json:"notes"`
}

// Meal log eaten_at sources.
const (
	EatenAtSourceAuto   = "auto"
	EatenAtSourcePhoto  = "photo"
	EatenAtSourceManual = "manual"
)

// MealLogDiner is a resolved diner (user id + display name) attached to a meal log.
type MealLogDiner struct {
	UserID int64  `json:"user_id"`
	Name   string `json:"name"`
}

// IngredientSuggestion helps autocomplete ingredient names and default units.
type IngredientSuggestion struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	Unit string `json:"unit"`
}

// Ingredient represents a canonical ingredient or seasoning in a space's catalog.
type Ingredient struct {
	ID         int64  `json:"id"`
	SpaceID    int64  `json:"space_id"`
	Name       string `json:"name"`
	Kind       string `json:"kind"` // ingredient | seasoning
	Unit       string `json:"unit"`
	UsageCount int    `json:"usage_count"`
}

// Unit represents a selectable ingredient/seasoning measurement unit.
type Unit struct {
	ID      int64  `json:"id"`
	SpaceID int64  `json:"space_id"`
	Name    string `json:"name"`
	Builtin bool   `json:"builtin"`
}

// SlotConfig defines one requested day + meal slot when creating/generating a plan.
type SlotConfig struct {
	DayOfWeek int    `json:"day_of_week"` // 1=Mon ... 7=Sun
	MealType  string `json:"meal_type"`   // breakfast | lunch | dinner | snack
	DishCount int    `json:"dish_count"`  // 1..6
}

// PlanItem is a concrete dish placed into a day/meal slot of a meal plan.
type PlanItem struct {
	ID          int64            `json:"id"`
	PlanID      int64            `json:"plan_id"`
	DayOfWeek   int              `json:"day_of_week"` // 1..7
	MealType    string           `json:"meal_type"`
	DishID      int64            `json:"dish_id"`
	DishName    string           `json:"dish_name"`
	Category    string           `json:"category"`
	Source      string           `json:"source"`         // homemade | takeout
	Shop        string           `json:"shop,omitempty"` // takeout only
	Servings    float64          `json:"servings"`
	Position    int              `json:"position"`
	Ingredients []DishIngredient `json:"ingredients,omitempty"`
}

// Label is the dish name for plain-text and email output, marking takeout dishes.
func (it PlanItem) Label() string {
	if it.Source == DishSourceTakeout {
		return it.DishName + "（外卖）"
	}
	return it.DishName
}

// GrocerySource tracks which dish/slot contributed to a grocery item.
type GrocerySource struct {
	DishName  string  `json:"dish_name"`
	DayOfWeek int     `json:"day_of_week"`
	MealType  string  `json:"meal_type"`
	Quantity  float64 `json:"quantity"`
	Unit      string  `json:"unit"`
}

// GroceryUnitTotal is an aggregated amount in one unit.
type GroceryUnitTotal struct {
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
}

// GroceryItem is an aggregated ingredient or seasoning needed for a meal plan.
type GroceryItem struct {
	Key     string             `json:"key"` // normalized key for shopping check state
	Name    string             `json:"name"`
	Kind    string             `json:"kind"` // ingredient | seasoning
	Totals  []GroceryUnitTotal `json:"totals"`
	Checked bool               `json:"checked"`
	Sources []GrocerySource    `json:"sources"`
}

// MealPlan represents a multi-day meal plan inside a space.
type MealPlan struct {
	ID          int64         `json:"id"`
	UserID      int64         `json:"user_id"`
	SpaceID     int64         `json:"space_id"`
	Title       string        `json:"title"`
	StartDate   string        `json:"start_date,omitempty"` // optional YYYY-MM-DD
	Status      string        `json:"status"`               // draft | confirmed
	Slots       []SlotConfig  `json:"slots"`
	Items       []PlanItem    `json:"items"`
	Groceries   []GroceryItem `json:"groceries,omitempty"`
	ConfirmedAt *time.Time    `json:"confirmed_at,omitempty"`
	CreatedAt   time.Time     `json:"created_at"`
	UpdatedAt   time.Time     `json:"updated_at"`
}

// Mail kinds used by scheduled policies and the mail audit log.
const (
	MailKindWeeklySummary = "weekly_summary" // 每周餐饮总结
	MailKindPlanNotice    = "plan_notice"    // 菜谱规划开始提醒
	MailKindPlanShare     = "plan_share"     // 手动分享菜谱
	MailKindInvite        = "invite"         // 注册邀请
	MailKindTest          = "test"           // SMTP 测试
)

// Mail policy recipient modes.
const (
	MailRecipientsAll      = "all"      // 空间内所有已填写邮箱的成员
	MailRecipientsSelected = "selected" // 指定成员 + 额外邮箱
)

// Mail delivery triggers and statuses.
const (
	MailTriggerSchedule = "schedule"
	MailTriggerManual   = "manual"

	MailStatusSuccess = "success"
	MailStatusFailed  = "failed"
	MailStatusSkipped = "skipped"
)

// MailPolicy is a per-space scheduled email strategy that can be toggled on/off.
type MailPolicy struct {
	ID               int64      `json:"id"`
	SpaceID          int64      `json:"space_id"`
	Kind             string     `json:"kind"` // weekly_summary | plan_notice
	Enabled          bool       `json:"enabled"`
	Weekday          int        `json:"weekday"`   // 1=Mon ... 7=Sun (weekly_summary only)
	SendTime         string     `json:"send_time"` // HH:MM (server local time)
	RecipientMode    string     `json:"recipient_mode"`
	RecipientUserIDs []int64    `json:"recipient_user_ids"`
	ExtraEmails      []string   `json:"extra_emails"`
	LastRunAt        *time.Time `json:"last_run_at,omitempty"`
	LastStatus       string     `json:"last_status,omitempty"`
	LastError        string     `json:"last_error,omitempty"`
	UpdatedBy        int64      `json:"updated_by,omitempty"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

// MailLog is one audited outbound email attempt (scheduled or manual).
type MailLog struct {
	ID              int64     `json:"id"`
	SpaceID         int64     `json:"space_id"`
	SpaceName       string    `json:"space_name,omitempty"`
	PolicyID        int64     `json:"policy_id,omitempty"`
	PlanID          int64     `json:"plan_id,omitempty"`
	Kind            string    `json:"kind"`
	Trigger         string    `json:"trigger"` // schedule | manual
	Status          string    `json:"status"`  // success | failed | skipped
	Subject         string    `json:"subject"`
	Recipients      []string  `json:"recipients"`
	Error           string    `json:"error,omitempty"`
	DedupeKey       string    `json:"dedupe_key,omitempty"`
	Attempt         int       `json:"attempt"`
	DurationMs      int64     `json:"duration_ms"`
	TriggeredBy     int64     `json:"triggered_by,omitempty"`
	TriggeredByName string    `json:"triggered_by_name,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
}

// MailRecipientCandidate is a space member with their notification email state.
type MailRecipientCandidate struct {
	UserID      int64  `json:"user_id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Role        string `json:"role"`
	HasEmail    bool   `json:"has_email"`
	EmailMasked string `json:"email_masked,omitempty"`
	Disabled    bool   `json:"disabled"`
	Email       string `json:"-"`
}

// DishEaten summarises how often a library dish shows up in meal logs.
type DishEaten struct {
	Count    int    `json:"count"`
	LastDate string `json:"last_date"` // YYYY-MM-DD
}

// MealStats aggregates meal logs over a date range. Every log is exactly one of Homemade, Takeout
// (at least one takeout dish) or Unlinked (no library dish, so its source is unknown).
type MealStats struct {
	Logs     int            `json:"logs"`
	Photos   int            `json:"photos"`
	Homemade int            `json:"homemade"`
	Takeout  int            `json:"takeout"`
	Unlinked int            `json:"unlinked"`
	Daily    []DayStat      `json:"daily"`  // only days with logs, oldest first
	Meals    []MealTypeStat `json:"meals"`  // breakfast, lunch, dinner, snack
	Dishes   []DishStat     `json:"dishes"` // most eaten first
	Shops    []ShopStat     `json:"shops"`  // most ordered first
}

// DayStat counts one day's logs by source.
type DayStat struct {
	Date     string `json:"date"`
	Homemade int    `json:"homemade"`
	Takeout  int    `json:"takeout"`
	Unlinked int    `json:"unlinked"`
}

// MealTypeStat counts the logs of one meal slot.
type MealTypeStat struct {
	MealType string `json:"meal_type"`
	Count    int    `json:"count"`
	Takeout  int    `json:"takeout"`
}

// DishStat counts the meals that included one library dish.
type DishStat struct {
	DishID   int64  `json:"dish_id"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Source   string `json:"source"`
	Shop     string `json:"shop"`
	ImageURL string `json:"image_url,omitempty"`
	Count    int    `json:"count"`
	LastDate string `json:"last_date"`
}

// ShopStat counts the takeout meals ordered from one restaurant; Shop is empty when not filled in.
type ShopStat struct {
	Shop     string `json:"shop"`
	Count    int    `json:"count"`
	LastDate string `json:"last_date"`
}
