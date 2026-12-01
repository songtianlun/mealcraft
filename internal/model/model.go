package model

import "time"

// User roles.
const (
	RoleAdmin = "admin"
	RoleUser  = "user"
)

// Ingredient kinds.
const (
	KindIngredient = "ingredient"
	KindSeasoning  = "seasoning"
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

// User represents a registered account.
type User struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username"`
	DisplayName  string    `json:"display_name"`
	PasswordHash string    `json:"-"`
	Role         string    `json:"role"`
	Disabled     bool      `json:"disabled"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// SystemSettings stores admin-controlled registration policy.
type SystemSettings struct {
	AllowRegistration       bool `json:"allow_registration"`
	AllowInviteRegistration bool `json:"allow_invite_registration"`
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

// Dish represents a recipe/dish the user can cook.
type Dish struct {
	ID          int64            `json:"id"`
	UserID      int64            `json:"user_id"`
	Name        string           `json:"name"`
	Category    string           `json:"category"`   // 荤菜, 素菜, 半荤半素, 汤羹, 主食, 凉菜, 早餐, 其他
	MealTypes   []string         `json:"meal_types"` // breakfast, lunch, dinner, snack
	Notes       string           `json:"notes"`
	Ingredients []DishIngredient `json:"ingredients"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
}

// IngredientSuggestion helps autocomplete ingredient names and default units.
type IngredientSuggestion struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	Unit string `json:"unit"`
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
	Servings    float64          `json:"servings"`
	Position    int              `json:"position"`
	Ingredients []DishIngredient `json:"ingredients,omitempty"`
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

// MealPlan represents a user's multi-day meal plan.
type MealPlan struct {
	ID          int64         `json:"id"`
	UserID      int64         `json:"user_id"`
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
