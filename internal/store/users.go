package store

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/model"
)

// GetSettings retrieves admin-controlled registration settings.
func (s *Store) GetSettings() (model.SystemSettings, error) {
	rows, err := s.db.Query(`SELECT key, value FROM settings WHERE key IN ('allow_registration', 'allow_invite_registration')`)
	if err != nil {
		return model.SystemSettings{}, err
	}
	defer rows.Close()

	out := model.SystemSettings{
		AllowRegistration:       false,
		AllowInviteRegistration: true,
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return out, err
		}
		switch k {
		case "allow_registration":
			out.AllowRegistration = v == "true"
		case "allow_invite_registration":
			out.AllowInviteRegistration = v == "true"
		}
	}
	return out, rows.Err()
}

// UpdateSettings persists registration settings.
func (s *Store) UpdateSettings(settings model.SystemSettings) (model.SystemSettings, error) {
	boolStr := func(b bool) string {
		if b {
			return "true"
		}
		return "false"
	}
	tx, err := s.db.Begin()
	if err != nil {
		return settings, err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`INSERT OR REPLACE INTO settings (key, value) VALUES ('allow_registration', ?)`, boolStr(settings.AllowRegistration)); err != nil {
		return settings, err
	}
	if _, err := tx.Exec(`INSERT OR REPLACE INTO settings (key, value) VALUES ('allow_invite_registration', ?)`, boolStr(settings.AllowInviteRegistration)); err != nil {
		return settings, err
	}
	if err := tx.Commit(); err != nil {
		return settings, err
	}
	return settings, nil
}

// GetAuthStatus returns public registration state (whether an admin exists + registration switches).
func (s *Store) GetAuthStatus() (model.AuthStatus, error) {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count); err != nil {
		return model.AuthStatus{}, err
	}
	settings, err := s.GetSettings()
	if err != nil {
		return model.AuthStatus{}, err
	}
	return model.AuthStatus{
		HasAdmin:                count > 0,
		AllowRegistration:       settings.AllowRegistration,
		AllowInviteRegistration: settings.AllowInviteRegistration,
	}, nil
}

// RegisterUser creates a new user following registration policy, creates their personal default space,
// joins them to the global family space, and remembers their default space.
func (s *Store) RegisterUser(username, displayName, passwordHash, inviteCode string) (model.User, error) {
	username = strings.TrimSpace(username)
	displayName = strings.TrimSpace(displayName)
	inviteCode = strings.TrimSpace(strings.ToUpper(inviteCode))
	if displayName == "" {
		displayName = username
	}

	tx, err := s.db.Begin()
	if err != nil {
		return model.User{}, err
	}
	defer tx.Rollback()

	var userCount int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&userCount); err != nil {
		return model.User{}, err
	}

	role := model.RoleUser
	var usedInviteID int64

	if userCount == 0 {
		role = model.RoleAdmin
	} else {
		var allowReg, allowInvite string
		_ = tx.QueryRow(`SELECT value FROM settings WHERE key = 'allow_registration'`).Scan(&allowReg)
		_ = tx.QueryRow(`SELECT value FROM settings WHERE key = 'allow_invite_registration'`).Scan(&allowInvite)

		openReg := allowReg == "true"
		inviteReg := allowInvite == "true"

		if !openReg && !inviteReg {
			return model.User{}, ErrRegistrationOff
		}
		if !openReg && inviteReg {
			if inviteCode == "" {
				return model.User{}, ErrInviteRequired
			}
			inv, err := validateInviteTx(tx, inviteCode)
			if err != nil {
				return model.User{}, err
			}
			usedInviteID = inv.ID
		} else if openReg && inviteCode != "" {
			inv, err := validateInviteTx(tx, inviteCode)
			if err != nil {
				return model.User{}, err
			}
			usedInviteID = inv.ID
		}
	}

	now := time.Now().UTC()
	res, err := tx.Exec(
		`INSERT INTO users (username, display_name, password_hash, role, disabled, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`,
		username, displayName, passwordHash, role, now, now,
	)
	if err != nil {
		if isUniqueConstraint(err) {
			return model.User{}, ErrConflict
		}
		return model.User{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.User{}, err
	}

	if usedInviteID > 0 {
		if _, err := tx.Exec(`UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ?`, usedInviteID); err != nil {
			return model.User{}, err
		}
	}

	globalSpaceID, err := ensureGlobalSpaceTx(tx)
	if err != nil {
		return model.User{}, err
	}
	personalSpaceID, err := ensureUserSpacesTx(tx, globalSpaceID, id, displayName, username, role == model.RoleAdmin)
	if err != nil {
		return model.User{}, err
	}
	if _, err := tx.Exec(`UPDATE users SET last_space_id = ? WHERE id = ?`, personalSpaceID, id); err != nil {
		return model.User{}, err
	}

	if err := tx.Commit(); err != nil {
		return model.User{}, err
	}

	return model.User{
		ID:          id,
		Username:    username,
		DisplayName: displayName,
		Role:        role,
		Disabled:    false,
		LastSpaceID: personalSpaceID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

func validateInviteTx(tx *sql.Tx, code string) (model.InviteCode, error) {
	var inv model.InviteCode
	var expires sql.NullTime
	var revoked int
	err := tx.QueryRow(
		`SELECT id, code, note, created_by, max_uses, used_count, expires_at, revoked, created_at FROM invite_codes WHERE code = ?`,
		code,
	).Scan(&inv.ID, &inv.Code, &inv.Note, &inv.CreatedBy, &inv.MaxUses, &inv.UsedCount, &expires, &revoked, &inv.CreatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return inv, ErrInviteInvalid
		}
		return inv, err
	}
	inv.Revoked = revoked != 0
	if expires.Valid {
		t := expires.Time
		inv.ExpiresAt = &t
	}
	if inv.Revoked {
		return inv, ErrInviteInvalid
	}
	if inv.MaxUses > 0 && inv.UsedCount >= inv.MaxUses {
		return inv, ErrInviteInvalid
	}
	if inv.ExpiresAt != nil && time.Now().UTC().After(*inv.ExpiresAt) {
		return inv, ErrInviteInvalid
	}
	return inv, nil
}

// CreateUserAdmin allows an admin to directly create a user account with their default & global spaces.
func (s *Store) CreateUserAdmin(username, displayName, passwordHash, role string) (model.User, error) {
	username = strings.TrimSpace(username)
	displayName = strings.TrimSpace(displayName)
	if displayName == "" {
		displayName = username
	}
	if role != model.RoleAdmin && role != model.RoleUser {
		role = model.RoleUser
	}
	now := time.Now().UTC()

	tx, err := s.db.Begin()
	if err != nil {
		return model.User{}, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`INSERT INTO users (username, display_name, password_hash, role, disabled, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`,
		username, displayName, passwordHash, role, now, now,
	)
	if err != nil {
		if isUniqueConstraint(err) {
			return model.User{}, ErrConflict
		}
		return model.User{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.User{}, err
	}

	globalSpaceID, err := ensureGlobalSpaceTx(tx)
	if err != nil {
		return model.User{}, err
	}
	personalSpaceID, err := ensureUserSpacesTx(tx, globalSpaceID, id, displayName, username, role == model.RoleAdmin)
	if err != nil {
		return model.User{}, err
	}
	if _, err := tx.Exec(`UPDATE users SET last_space_id = ? WHERE id = ?`, personalSpaceID, id); err != nil {
		return model.User{}, err
	}

	if err := tx.Commit(); err != nil {
		return model.User{}, err
	}

	return model.User{
		ID:          id,
		Username:    username,
		DisplayName: displayName,
		Role:        role,
		Disabled:    false,
		LastSpaceID: personalSpaceID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

// GetUserByUsername fetches a user including password hash for authentication.
func (s *Store) GetUserByUsername(username string) (model.User, error) {
	var u model.User
	var disabled int
	var lastSpace sql.NullInt64
	err := s.db.QueryRow(
		`SELECT id, username, display_name, email, password_hash, role, disabled, last_space_id, created_at, updated_at FROM users WHERE username = ?`,
		strings.TrimSpace(username),
	).Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.PasswordHash, &u.Role, &disabled, &lastSpace, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return u, ErrNotFound
		}
		return u, err
	}
	u.Disabled = disabled != 0
	if lastSpace.Valid {
		u.LastSpaceID = lastSpace.Int64
	}
	return u, nil
}

// GetUserByID fetches a user by primary key.
func (s *Store) GetUserByID(id int64) (model.User, error) {
	var u model.User
	var disabled int
	var lastSpace sql.NullInt64
	err := s.db.QueryRow(
		`SELECT id, username, display_name, email, password_hash, role, disabled, last_space_id, created_at, updated_at FROM users WHERE id = ?`,
		id,
	).Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.PasswordHash, &u.Role, &disabled, &lastSpace, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return u, ErrNotFound
		}
		return u, err
	}
	u.Disabled = disabled != 0
	if lastSpace.Valid {
		u.LastSpaceID = lastSpace.Int64
	}
	return u, nil
}

// ListUsers returns all users sorted by ID ascending.
func (s *Store) ListUsers() ([]model.User, error) {
	rows, err := s.db.Query(`SELECT id, username, display_name, email, role, disabled, last_space_id, created_at, updated_at FROM users ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]model.User, 0)
	for rows.Next() {
		var u model.User
		var disabled int
		var lastSpace sql.NullInt64
		if err := rows.Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.Role, &disabled, &lastSpace, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		u.Disabled = disabled != 0
		if lastSpace.Valid {
			u.LastSpaceID = lastSpace.Int64
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

// UpdateUserAdmin updates role, display name, disabled state, and/or password hash.
func (s *Store) UpdateUserAdmin(targetID int64, displayName, role *string, disabled *bool, passwordHash *string, email *string) (model.User, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return model.User{}, err
	}
	defer tx.Rollback()

	var u model.User
	var curDisabled int
	var lastSpace sql.NullInt64
	err = tx.QueryRow(
		`SELECT id, username, display_name, email, password_hash, role, disabled, last_space_id, created_at, updated_at FROM users WHERE id = ?`,
		targetID,
	).Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.PasswordHash, &u.Role, &curDisabled, &lastSpace, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return u, ErrNotFound
		}
		return u, err
	}
	u.Disabled = curDisabled != 0
	if lastSpace.Valid {
		u.LastSpaceID = lastSpace.Int64
	}

	nextRole := u.Role
	if role != nil && (*role == model.RoleAdmin || *role == model.RoleUser) {
		nextRole = *role
	}
	nextDisabled := u.Disabled
	if disabled != nil {
		nextDisabled = *disabled
	}

	if u.Role == model.RoleAdmin && !u.Disabled && (nextRole != model.RoleAdmin || nextDisabled) {
		var activeAdmins int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0`).Scan(&activeAdmins); err != nil {
			return u, err
		}
		if activeAdmins <= 1 {
			return u, ErrLastAdmin
		}
	}

	if displayName != nil {
		u.DisplayName = strings.TrimSpace(*displayName)
		if u.DisplayName == "" {
			u.DisplayName = u.Username
		}
	}
	if email != nil {
		u.Email = strings.TrimSpace(*email)
	}
	u.Role = nextRole
	u.Disabled = nextDisabled
	if passwordHash != nil && *passwordHash != "" {
		u.PasswordHash = *passwordHash
	}
	u.UpdatedAt = time.Now().UTC()

	disInt := 0
	if u.Disabled {
		disInt = 1
	}
	if _, err := tx.Exec(
		`UPDATE users SET display_name = ?, email = ?, role = ?, disabled = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
		u.DisplayName, u.Email, u.Role, disInt, u.PasswordHash, u.UpdatedAt, u.ID,
	); err != nil {
		return u, err
	}
	if err := tx.Commit(); err != nil {
		return u, err
	}
	return u, nil
}

// UpdateUserEmail sets the user's own notification email (empty string clears it).
func (s *Store) UpdateUserEmail(userID int64, email string) error {
	res, err := s.db.Exec(`UPDATE users SET email = ?, updated_at = ? WHERE id = ?`, strings.TrimSpace(email), time.Now().UTC(), userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// UpdatePassword updates a user's own password hash.
func (s *Store) UpdatePassword(userID int64, passwordHash string) error {
	res, err := s.db.Exec(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, passwordHash, time.Now().UTC(), userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteUserAdmin deletes a user while preventing self-deletion or removing the last admin.
func (s *Store) DeleteUserAdmin(actorID, targetID int64) error {
	if actorID == targetID {
		return ErrCannotDeleteSelf
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var role string
	var disabled int
	if err := tx.QueryRow(`SELECT role, disabled FROM users WHERE id = ?`, targetID).Scan(&role, &disabled); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if role == model.RoleAdmin && disabled == 0 {
		var activeAdmins int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0`).Scan(&activeAdmins); err != nil {
			return err
		}
		if activeAdmins <= 1 {
			return ErrLastAdmin
		}
	}
	// Clean up the deleted user's personal default space.
	if _, err := tx.Exec(`DELETE FROM spaces WHERE kind = ? AND owner_id = ?`, model.SpaceKindPersonal, targetID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM users WHERE id = ?`, targetID); err != nil {
		return err
	}
	return tx.Commit()
}

// CreateInvite creates a new registration invite code.
func (s *Store) CreateInvite(createdBy int64, note string, maxUses int, expiresInDays int) (model.InviteCode, error) {
	if maxUses < 0 {
		maxUses = 1
	}
	var expiresAt *time.Time
	if expiresInDays > 0 {
		t := time.Now().UTC().Add(time.Duration(expiresInDays) * 24 * time.Hour)
		expiresAt = &t
	}
	code, err := auth.GenerateInviteCode()
	if err != nil {
		return model.InviteCode{}, err
	}
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO invite_codes (code, note, created_by, max_uses, used_count, expires_at, revoked, created_at) VALUES (?, ?, ?, ?, 0, ?, 0, ?)`,
		code, strings.TrimSpace(note), createdBy, maxUses, expiresAt, now,
	)
	if err != nil {
		return model.InviteCode{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return model.InviteCode{}, err
	}
	return model.InviteCode{
		ID:        id,
		Code:      code,
		Note:      strings.TrimSpace(note),
		CreatedBy: createdBy,
		MaxUses:   maxUses,
		UsedCount: 0,
		ExpiresAt: expiresAt,
		Revoked:   false,
		CreatedAt: now,
	}, nil
}

// ListInvites returns all invite codes newest first.
func (s *Store) ListInvites() ([]model.InviteCode, error) {
	rows, err := s.db.Query(`SELECT id, code, note, created_by, max_uses, used_count, expires_at, revoked, created_at FROM invite_codes ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	invites := make([]model.InviteCode, 0)
	for rows.Next() {
		var inv model.InviteCode
		var expires sql.NullTime
		var revoked int
		if err := rows.Scan(&inv.ID, &inv.Code, &inv.Note, &inv.CreatedBy, &inv.MaxUses, &inv.UsedCount, &expires, &revoked, &inv.CreatedAt); err != nil {
			return nil, err
		}
		inv.Revoked = revoked != 0
		if expires.Valid {
			t := expires.Time
			inv.ExpiresAt = &t
		}
		invites = append(invites, inv)
	}
	return invites, rows.Err()
}

// RevokeInvite marks an invite code as revoked.
func (s *Store) RevokeInvite(id int64) error {
	res, err := s.db.Exec(`UPDATE invite_codes SET revoked = 1 WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteInvite permanently removes an invite code.
func (s *Store) DeleteInvite(id int64) error {
	res, err := s.db.Exec(`DELETE FROM invite_codes WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func isUniqueConstraint(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unique constraint") || strings.Contains(msg, "constraint failed")
}
