package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// ListDishes returns all dishes belonging to a space with their ingredients loaded.
func (s *Store) ListDishes(spaceID int64) ([]model.Dish, error) {
	rows, err := s.db.Query(
		`SELECT id, user_id, space_id, name, category, meal_types, source, shop, notes, image_url, created_at, updated_at
		 FROM dishes WHERE space_id = ? ORDER BY updated_at DESC, id DESC`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	dishes := make([]model.Dish, 0)
	dishIndex := make(map[int64]int)
	for rows.Next() {
		var d model.Dish
		var mealTypesJSON string
		if err := rows.Scan(&d.ID, &d.UserID, &d.SpaceID, &d.Name, &d.Category, &mealTypesJSON, &d.Source, &d.Shop, &d.Notes, &d.ImageURL, &d.CreatedAt, &d.UpdatedAt); err != nil {
			return nil, err
		}
		d.MealTypes = parseMealTypes(mealTypesJSON)
		d.Ingredients = make([]model.DishIngredient, 0)
		dishIndex[d.ID] = len(dishes)
		dishes = append(dishes, d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(dishes) == 0 {
		return dishes, nil
	}

	ingRows, err := s.db.Query(
		`SELECT di.id, di.dish_id, di.name, di.kind, di.quantity, di.unit, di.note
		 FROM dish_ingredients di
		 JOIN dishes d ON d.id = di.dish_id
		 WHERE d.space_id = ?
		 ORDER BY di.id ASC`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer ingRows.Close()

	for ingRows.Next() {
		var ing model.DishIngredient
		if err := ingRows.Scan(&ing.ID, &ing.DishID, &ing.Name, &ing.Kind, &ing.Quantity, &ing.Unit, &ing.Note); err != nil {
			return nil, err
		}
		if idx, ok := dishIndex[ing.DishID]; ok {
			dishes[idx].Ingredients = append(dishes[idx].Ingredients, ing)
		}
	}
	return dishes, ingRows.Err()
}

// GetDish loads a single dish inside spaceID.
func (s *Store) GetDish(spaceID, dishID int64) (model.Dish, error) {
	var d model.Dish
	var mealTypesJSON string
	err := s.db.QueryRow(
		`SELECT id, user_id, space_id, name, category, meal_types, source, shop, notes, image_url, created_at, updated_at
		 FROM dishes WHERE id = ? AND space_id = ?`,
		dishID, spaceID,
	).Scan(&d.ID, &d.UserID, &d.SpaceID, &d.Name, &d.Category, &mealTypesJSON, &d.Source, &d.Shop, &d.Notes, &d.ImageURL, &d.CreatedAt, &d.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return d, ErrNotFound
		}
		return d, err
	}
	d.MealTypes = parseMealTypes(mealTypesJSON)
	d.Ingredients = make([]model.DishIngredient, 0)

	rows, err := s.db.Query(
		`SELECT id, dish_id, name, kind, quantity, unit, note FROM dish_ingredients WHERE dish_id = ? ORDER BY id ASC`,
		dishID,
	)
	if err != nil {
		return d, err
	}
	defer rows.Close()

	for rows.Next() {
		var ing model.DishIngredient
		if err := rows.Scan(&ing.ID, &ing.DishID, &ing.Name, &ing.Kind, &ing.Quantity, &ing.Unit, &ing.Note); err != nil {
			return d, err
		}
		d.Ingredients = append(d.Ingredients, ing)
	}
	return d, rows.Err()
}

// CreateDish inserts a dish and all of its ingredient/seasoning rows into a space.
func (s *Store) CreateDish(userID, spaceID int64, input model.Dish) (model.Dish, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return model.Dish{}, err
	}
	defer tx.Rollback()

	d, err := createDishTx(tx, userID, spaceID, input)
	if err != nil {
		return model.Dish{}, err
	}
	if err := tx.Commit(); err != nil {
		return model.Dish{}, err
	}
	return d, nil
}

func createDishTx(tx *sql.Tx, userID, spaceID int64, input model.Dish) (model.Dish, error) {
	d := normalizeDish(input)
	d.UserID = userID
	d.SpaceID = spaceID
	now := time.Now().UTC()
	d.CreatedAt = now
	d.UpdatedAt = now

	mealTypesJSON, _ := json.Marshal(d.MealTypes)

	res, err := tx.Exec(
		`INSERT INTO dishes (user_id, space_id, name, category, meal_types, source, shop, notes, image_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		d.UserID, d.SpaceID, d.Name, d.Category, string(mealTypesJSON), d.Source, d.Shop, d.Notes, d.ImageURL, d.CreatedAt, d.UpdatedAt,
	)
	if err != nil {
		return model.Dish{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.Dish{}, err
	}
	d.ID = id

	savedIngs, err := saveDishIngredientsTx(tx, d.SpaceID, d.ID, d.Ingredients)
	if err != nil {
		return model.Dish{}, err
	}
	d.Ingredients = savedIngs
	return d, nil
}

// UpdateDish replaces a dish's metadata and ingredient rows atomically within a space.
// An empty source keeps the stored source and shop, so clients unaware of takeout dishes don't reset them.
func (s *Store) UpdateDish(spaceID, dishID int64, input model.Dish) (model.Dish, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return model.Dish{}, err
	}
	defer tx.Rollback()

	var ownerUserID int64
	var createdAt time.Time
	var source, shop string
	if err := tx.QueryRow(`SELECT user_id, created_at, source, shop FROM dishes WHERE id = ? AND space_id = ?`, dishID, spaceID).Scan(&ownerUserID, &createdAt, &source, &shop); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return model.Dish{}, ErrNotFound
		}
		return model.Dish{}, err
	}
	if input.Source == "" {
		input.Source, input.Shop = source, shop
	}
	d := normalizeDish(input)
	d.ID = dishID
	d.SpaceID = spaceID
	d.UpdatedAt = time.Now().UTC()
	mealTypesJSON, _ := json.Marshal(d.MealTypes)
	d.UserID = ownerUserID
	d.CreatedAt = createdAt

	if _, err := tx.Exec(
		`UPDATE dishes SET name = ?, category = ?, meal_types = ?, source = ?, shop = ?, notes = ?, image_url = ?, updated_at = ? WHERE id = ? AND space_id = ?`,
		d.Name, d.Category, string(mealTypesJSON), d.Source, d.Shop, d.Notes, d.ImageURL, d.UpdatedAt, dishID, spaceID,
	); err != nil {
		return model.Dish{}, err
	}

	if _, err := tx.Exec(`DELETE FROM dish_ingredients WHERE dish_id = ?`, dishID); err != nil {
		return model.Dish{}, err
	}

	savedIngs, err := saveDishIngredientsTx(tx, spaceID, dishID, d.Ingredients)
	if err != nil {
		return model.Dish{}, err
	}
	d.Ingredients = savedIngs

	if err := tx.Commit(); err != nil {
		return model.Dish{}, err
	}
	return d, nil
}

// DeleteDish deletes a dish inside spaceID.
func (s *Store) DeleteDish(spaceID, dishID int64) error {
	res, err := s.db.Exec(`DELETE FROM dishes WHERE id = ? AND space_id = ?`, dishID, spaceID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ListIngredientSuggestions returns distinct canonical ingredients/seasonings in a space.
func (s *Store) ListIngredientSuggestions(spaceID int64) ([]model.IngredientSuggestion, error) {
	items, err := s.ListIngredients(spaceID)
	if err != nil {
		return nil, err
	}
	out := make([]model.IngredientSuggestion, 0, len(items))
	for _, it := range items {
		out = append(out, model.IngredientSuggestion{
			Name: it.Name,
			Kind: it.Kind,
			Unit: it.Unit,
		})
	}
	return out, nil
}

// SeedSampleDishes adds a curated set of home-cooked Chinese dishes into a space.
func (s *Store) SeedSampleDishes(userID, spaceID int64) ([]model.Dish, error) {
	samples := []model.Dish{
		{
			Name:      "西红柿炒鸡蛋",
			Category:  "半荤半素",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "鸡蛋滑炒盛出，番茄炒出沙后合炒，加少许白糖提鲜。",
			Ingredients: []model.DishIngredient{
				{Name: "番茄", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 3, Unit: "个"},
				{Name: "小葱", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 20, Unit: "ml"},
				{Name: "盐", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
				{Name: "白糖", Kind: model.KindSeasoning, Quantity: 5, Unit: "g"},
			},
		},
		{
			Name:      "蒜蓉西兰花",
			Category:  "素菜",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "西兰花焯水 1 分钟捞出，热油爆香蒜末翻炒出锅。",
			Ingredients: []model.DishIngredient{
				{Name: "西兰花", Kind: model.KindIngredient, Quantity: 300, Unit: "g"},
				{Name: "大蒜", Kind: model.KindIngredient, Quantity: 4, Unit: "瓣"},
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 15, Unit: "ml"},
				{Name: "蚝油", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "盐", Kind: model.KindSeasoning, Quantity: 2, Unit: "g"},
			},
		},
		{
			Name:      "青椒土豆丝",
			Category:  "素菜",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "土豆切丝洗净淀粉，大火快炒，出锅前淋一勺陈醋。",
			Ingredients: []model.DishIngredient{
				{Name: "土豆", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
				{Name: "青椒", Kind: model.KindIngredient, Quantity: 1, Unit: "个"},
				{Name: "大蒜", Kind: model.KindIngredient, Quantity: 3, Unit: "瓣"},
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 20, Unit: "ml"},
				{Name: "陈醋", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "盐", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
			},
		},
		{
			Name:      "宫保鸡丁",
			Category:  "荤菜",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "鸡胸肉切丁上浆滑油，调荔枝口料汁翻炒并下花生米。",
			Ingredients: []model.DishIngredient{
				{Name: "鸡胸肉", Kind: model.KindIngredient, Quantity: 250, Unit: "g"},
				{Name: "黄瓜", Kind: model.KindIngredient, Quantity: 0.5, Unit: "根"},
				{Name: "胡萝卜", Kind: model.KindIngredient, Quantity: 0.5, Unit: "根"},
				{Name: "花生米", Kind: model.KindIngredient, Quantity: 50, Unit: "g"},
				{Name: "大葱", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
				{Name: "生抽", Kind: model.KindSeasoning, Quantity: 2, Unit: "勺"},
				{Name: "陈醋", Kind: model.KindSeasoning, Quantity: 1.5, Unit: "勺"},
				{Name: "白糖", Kind: model.KindSeasoning, Quantity: 10, Unit: "g"},
				{Name: "豆瓣酱", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "淀粉", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
			},
		},
		{
			Name:      "红烧排骨",
			Category:  "荤菜",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "排骨冷水焯去血沫，炒糖色后小火炖煮 40 分钟收汁。",
			Ingredients: []model.DishIngredient{
				{Name: "猪肋排", Kind: model.KindIngredient, Quantity: 500, Unit: "g"},
				{Name: "生姜", Kind: model.KindIngredient, Quantity: 4, Unit: "片"},
				{Name: "大葱", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
				{Name: "冰糖", Kind: model.KindSeasoning, Quantity: 20, Unit: "g"},
				{Name: "生抽", Kind: model.KindSeasoning, Quantity: 2, Unit: "勺"},
				{Name: "老抽", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "料酒", Kind: model.KindSeasoning, Quantity: 2, Unit: "勺"},
				{Name: "八角", Kind: model.KindSeasoning, Quantity: 2, Unit: "个"},
			},
		},
		{
			Name:      "清蒸鲈鱼",
			Category:  "荤菜",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "水开上锅蒸 8 分钟，倒掉腥水铺葱丝淋热油和蒸鱼豉油。",
			Ingredients: []model.DishIngredient{
				{Name: "鲈鱼", Kind: model.KindIngredient, Quantity: 1, Unit: "条"},
				{Name: "生姜", Kind: model.KindIngredient, Quantity: 5, Unit: "片"},
				{Name: "小葱", Kind: model.KindIngredient, Quantity: 2, Unit: "根"},
				{Name: "蒸鱼豉油", Kind: model.KindSeasoning, Quantity: 2, Unit: "勺"},
				{Name: "料酒", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "食用油", Kind: model.KindSeasoning, Quantity: 20, Unit: "ml"},
			},
		},
		{
			Name:      "麻婆豆腐",
			Category:  "半荤半素",
			MealTypes: []string{model.MealLunch, model.MealDinner},
			Notes:     "嫩豆腐盐水焯烫，肉末煸香加豆瓣酱烧入味，分两次勾芡。",
			Ingredients: []model.DishIngredient{
				{Name: "嫩豆腐", Kind: model.KindIngredient, Quantity: 1, Unit: "盒"},
				{Name: "猪肉末", Kind: model.KindIngredient, Quantity: 100, Unit: "g"},
				{Name: "大蒜", Kind: model.KindIngredient, Quantity: 3, Unit: "瓣"},
				{Name: "小葱", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
				{Name: "豆瓣酱", Kind: model.KindSeasoning, Quantity: 1.5, Unit: "勺"},
				{Name: "花椒粉", Kind: model.KindSeasoning, Quantity: 3, Unit: "g"},
				{Name: "生抽", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
				{Name: "淀粉", Kind: model.KindSeasoning, Quantity: 1, Unit: "勺"},
			},
		},
		{
			Name:      "紫菜蛋花汤",
			Category:  "汤羹",
			MealTypes: []string{model.MealBreakfast, model.MealLunch, model.MealDinner},
			Notes:     "水开下紫菜虾皮，淋蛋液关火，滴几滴香油撒葱花。",
			Ingredients: []model.DishIngredient{
				{Name: "紫菜", Kind: model.KindIngredient, Quantity: 10, Unit: "g"},
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 2, Unit: "个"},
				{Name: "虾皮", Kind: model.KindIngredient, Quantity: 10, Unit: "g"},
				{Name: "小葱", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
				{Name: "香油", Kind: model.KindSeasoning, Quantity: 5, Unit: "ml"},
				{Name: "盐", Kind: model.KindSeasoning, Quantity: 2, Unit: "g"},
			},
		},
		{
			Name:      "牛奶燕麦鸡蛋早餐",
			Category:  "早餐",
			MealTypes: []string{model.MealBreakfast},
			Notes:     "热牛奶冲泡即食燕麦，配水煮蛋与水果，10 分钟快手早餐。",
			Ingredients: []model.DishIngredient{
				{Name: "纯牛奶", Kind: model.KindIngredient, Quantity: 250, Unit: "ml"},
				{Name: "即食燕麦", Kind: model.KindIngredient, Quantity: 50, Unit: "g"},
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 1, Unit: "个"},
				{Name: "香蕉", Kind: model.KindIngredient, Quantity: 1, Unit: "根"},
			},
		},
		{
			Name:      "全麦鸡蛋三明治",
			Category:  "早餐",
			MealTypes: []string{model.MealBreakfast, model.MealSnack},
			Notes:     "煎蛋配生菜番茄夹进全麦吐司，对半切开。",
			Ingredients: []model.DishIngredient{
				{Name: "全麦吐司", Kind: model.KindIngredient, Quantity: 2, Unit: "片"},
				{Name: "鸡蛋", Kind: model.KindIngredient, Quantity: 1, Unit: "个"},
				{Name: "生菜", Kind: model.KindIngredient, Quantity: 2, Unit: "片"},
				{Name: "番茄", Kind: model.KindIngredient, Quantity: 0.5, Unit: "个"},
				{Name: "黑胡椒", Kind: model.KindSeasoning, Quantity: 1, Unit: "g"},
			},
		},
	}

	existing, err := s.ListDishes(spaceID)
	if err != nil {
		return nil, err
	}
	existingNames := make(map[string]bool, len(existing))
	for _, d := range existing {
		existingNames[strings.TrimSpace(d.Name)] = true
	}

	created := make([]model.Dish, 0, len(samples))
	for _, sample := range samples {
		if existingNames[sample.Name] {
			continue
		}
		d, err := s.CreateDish(userID, spaceID, sample)
		if err != nil {
			return nil, err
		}
		created = append(created, d)
	}
	return created, nil
}

func normalizeDish(d model.Dish) model.Dish {
	d.Name = strings.TrimSpace(d.Name)
	d.Category = strings.TrimSpace(d.Category)
	if d.Category == "" {
		d.Category = "其他"
	}
	d.Shop = strings.TrimSpace(d.Shop)
	if d.Source == model.DishSourceTakeout {
		// Nothing to buy or cook, so takeout never contributes to the grocery list.
		d.Ingredients = nil
	} else {
		d.Source = model.DishSourceHomemade
		d.Shop = ""
	}
	d.Notes = strings.TrimSpace(d.Notes)
	d.ImageURL = strings.TrimSpace(d.ImageURL)

	validSet := map[string]bool{
		model.MealBreakfast: true,
		model.MealLunch:     true,
		model.MealDinner:    true,
		model.MealSnack:     true,
	}
	seen := make(map[string]bool)
	meals := make([]string, 0, len(d.MealTypes))
	for _, mt := range d.MealTypes {
		if validSet[mt] && !seen[mt] {
			seen[mt] = true
			meals = append(meals, mt)
		}
	}
	if len(meals) == 0 {
		meals = []string{model.MealLunch, model.MealDinner}
	}
	d.MealTypes = meals

	cleanIngs := make([]model.DishIngredient, 0, len(d.Ingredients))
	for _, ing := range d.Ingredients {
		name := strings.TrimSpace(ing.Name)
		if name == "" {
			continue
		}
		kind := strings.TrimSpace(ing.Kind)
		if kind != "" && kind != model.KindSeasoning && kind != model.KindIngredient {
			kind = model.KindIngredient
		}
		qty := ing.Quantity
		if qty < 0 {
			qty = 0
		}
		cleanIngs = append(cleanIngs, model.DishIngredient{
			Name:     name,
			Kind:     kind,
			Quantity: qty,
			Unit:     strings.TrimSpace(ing.Unit),
			Note:     strings.TrimSpace(ing.Note),
		})
	}
	d.Ingredients = cleanIngs
	return d
}

// saveDishIngredientsTx ensures every ingredient exists in the space's catalog (auto-creating
// missing ones and adopting canonical casing/defaults), auto-merges duplicate rows inside the
// same dish, and persists them to dish_ingredients.
func saveDishIngredientsTx(tx *sql.Tx, spaceID, dishID int64, input []model.DishIngredient) ([]model.DishIngredient, error) {
	resolved := make([]model.DishIngredient, 0, len(input))
	mergeIndex := make(map[string]int, len(input))

	for _, raw := range input {
		name := strings.TrimSpace(raw.Name)
		if name == "" {
			continue
		}
		rawUnit := strings.TrimSpace(raw.Unit)
		rawKind := strings.TrimSpace(raw.Kind)

		canonical, err := ensureIngredientTx(tx, spaceID, name, rawKind, rawUnit)
		if err != nil {
			return nil, err
		}

		finalKind := rawKind
		if finalKind == "" {
			finalKind = canonical.Kind
		} else {
			finalKind = normalizeIngredientKind(finalKind)
		}
		finalUnit := rawUnit
		if finalUnit == "" {
			finalUnit = canonical.Unit
		}
		if err := ensureUnitTx(tx, spaceID, finalUnit); err != nil {
			return nil, err
		}

		// Auto-merge duplicate entries in the same dish sharing the same ingredient name & unit.
		mergeKey := strings.ToLower(canonical.Name) + "\x00" + strings.ToLower(finalUnit)
		if idx, exists := mergeIndex[mergeKey]; exists {
			resolved[idx].Quantity = math.Round((resolved[idx].Quantity+raw.Quantity)*100) / 100
			if raw.Note != "" && !strings.Contains(resolved[idx].Note, raw.Note) {
				if resolved[idx].Note == "" {
					resolved[idx].Note = raw.Note
				} else {
					resolved[idx].Note += "；" + raw.Note
				}
			}
			continue
		}

		mergeIndex[mergeKey] = len(resolved)
		resolved = append(resolved, model.DishIngredient{
			DishID:   dishID,
			Name:     canonical.Name,
			Kind:     finalKind,
			Quantity: math.Round(raw.Quantity*100) / 100,
			Unit:     finalUnit,
			Note:     raw.Note,
		})
	}

	for i := range resolved {
		ing := &resolved[i]
		ingRes, err := tx.Exec(
			`INSERT INTO dish_ingredients (dish_id, name, kind, quantity, unit, note) VALUES (?, ?, ?, ?, ?, ?)`,
			ing.DishID, ing.Name, ing.Kind, ing.Quantity, ing.Unit, ing.Note,
		)
		if err != nil {
			return nil, err
		}
		ing.ID, _ = ingRes.LastInsertId()
	}
	return resolved, nil
}

func parseMealTypes(raw string) []string {
	var out []string
	if err := json.Unmarshal([]byte(raw), &out); err != nil || len(out) == 0 {
		return []string{model.MealLunch, model.MealDinner}
	}
	return out
}
