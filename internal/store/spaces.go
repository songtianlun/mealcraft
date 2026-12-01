package store

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/model"
)

// ListUserSpaces returns all spaces the user is a member of, ordered clearly:
// global family space -> user's personal default space -> custom & joined spaces.
func (s *Store) ListUserSpaces(userID int64) ([]model.Space, error) {
	rows, err := s.db.Query(
		`SELECT sp.id, sp.name, sp.kind, sp.description, COALESCE(sp.owner_id, 0), sp.is_default, sm.role,
		        (SELECT COUNT(*) FROM space_members m WHERE m.space_id = sp.id) AS member_count,
		        (SELECT COUNT(*) FROM dishes d WHERE d.space_id = sp.id) AS dish_count,
		        (SELECT COUNT(*) FROM meal_plans p WHERE p.space_id = sp.id) AS plan_count,
		        sp.created_at, sp.updated_at
		 FROM spaces sp
		 JOIN space_members sm ON sm.space_id = sp.id AND sm.user_id = ?
		 ORDER BY
		   CASE sp.kind
		     WHEN 'global' THEN 1
		     WHEN 'personal' THEN CASE WHEN sp.owner_id = ? THEN 2 ELSE 3 END
		     ELSE 4
		   END ASC,
		   sp.id ASC`,
		userID, userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	spaces := make([]model.Space, 0)
	for rows.Next() {
		var sp model.Space
		var isDef int
		if err := rows.Scan(
			&sp.ID, &sp.Name, &sp.Kind, &sp.Description, &sp.OwnerID, &isDef, &sp.MyRole,
			&sp.MemberCount, &sp.DishCount, &sp.PlanCount, &sp.CreatedAt, &sp.UpdatedAt,
		); err != nil {
			return nil, err
		}
		sp.IsDefault = isDef != 0
		spaces = append(spaces, sp)
	}
	return spaces, rows.Err()
}

// GetSpaceForUser returns a single space with the caller's role, or ErrNotFound if not a member.
func (s *Store) GetSpaceForUser(userID, spaceID int64) (model.Space, error) {
	var sp model.Space
	var isDef int
	err := s.db.QueryRow(
		`SELECT sp.id, sp.name, sp.kind, sp.description, COALESCE(sp.owner_id, 0), sp.is_default, sm.role,
		        (SELECT COUNT(*) FROM space_members m WHERE m.space_id = sp.id) AS member_count,
		        (SELECT COUNT(*) FROM dishes d WHERE d.space_id = sp.id) AS dish_count,
		        (SELECT COUNT(*) FROM meal_plans p WHERE p.space_id = sp.id) AS plan_count,
		        sp.created_at, sp.updated_at
		 FROM spaces sp
		 JOIN space_members sm ON sm.space_id = sp.id AND sm.user_id = ?
		 WHERE sp.id = ?`,
		userID, spaceID,
	).Scan(
		&sp.ID, &sp.Name, &sp.Kind, &sp.Description, &sp.OwnerID, &isDef, &sp.MyRole,
		&sp.MemberCount, &sp.DishCount, &sp.PlanCount, &sp.CreatedAt, &sp.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return sp, ErrNotFound
		}
		return sp, err
	}
	sp.IsDefault = isDef != 0
	return sp, nil
}

// GetUserSpaceRole returns the user's role in spaceID, or ErrForbidden if not a member.
func (s *Store) GetUserSpaceRole(userID, spaceID int64) (string, error) {
	var role string
	err := s.db.QueryRow(`SELECT role FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, userID).Scan(&role)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrForbidden
		}
		return "", err
	}
	return role, nil
}

// ResolveCurrentSpaceID returns the user's server-remembered last_space_id if valid,
// otherwise falls back to their personal default space (or first accessible space) and persists it.
func (s *Store) ResolveCurrentSpaceID(userID int64) (int64, error) {
	var lastID sql.NullInt64
	if err := s.db.QueryRow(`SELECT last_space_id FROM users WHERE id = ?`, userID).Scan(&lastID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, ErrNotFound
		}
		return 0, err
	}

	if lastID.Valid && lastID.Int64 > 0 {
		if _, err := s.GetUserSpaceRole(userID, lastID.Int64); err == nil {
			return lastID.Int64, nil
		}
	}

	// Fall back to user's own personal default space.
	var fallbackID int64
	err := s.db.QueryRow(
		`SELECT sp.id FROM spaces sp
		 JOIN space_members sm ON sm.space_id = sp.id AND sm.user_id = ?
		 ORDER BY
		   CASE WHEN sp.kind = 'personal' AND sp.owner_id = ? THEN 1
		        WHEN sp.kind = 'global' THEN 2
		        ELSE 3 END ASC,
		   sp.id ASC
		 LIMIT 1`,
		userID, userID,
	).Scan(&fallbackID)
	if err != nil {
		return 0, err
	}

	_, _ = s.db.Exec(`UPDATE users SET last_space_id = ?, updated_at = ? WHERE id = ?`, fallbackID, time.Now().UTC(), userID)
	return fallbackID, nil
}

// SetCurrentSpace persists the user's active space choice on the server.
func (s *Store) SetCurrentSpace(userID, spaceID int64) (model.Space, error) {
	sp, err := s.GetSpaceForUser(userID, spaceID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return sp, ErrForbidden
		}
		return sp, err
	}
	if _, err := s.db.Exec(`UPDATE users SET last_space_id = ?, updated_at = ? WHERE id = ?`, spaceID, time.Now().UTC(), userID); err != nil {
		return sp, err
	}
	return sp, nil
}

// CreateCustomSpace creates a new custom space owned by userID.
func (s *Store) CreateCustomSpace(userID int64, name, description string, switchTo bool) (model.Space, error) {
	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)
	now := time.Now().UTC()

	tx, err := s.db.Begin()
	if err != nil {
		return model.Space{}, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`INSERT INTO spaces (name, kind, description, owner_id, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`,
		name, model.SpaceKindCustom, description, userID, now, now,
	)
	if err != nil {
		return model.Space{}, err
	}
	spaceID, err := res.LastInsertId()
	if err != nil {
		return model.Space{}, err
	}

	if _, err := tx.Exec(
		`INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`,
		spaceID, userID, model.SpaceRoleOwner, now,
	); err != nil {
		return model.Space{}, err
	}

	if switchTo {
		if _, err := tx.Exec(`UPDATE users SET last_space_id = ?, updated_at = ? WHERE id = ?`, spaceID, now, userID); err != nil {
			return model.Space{}, err
		}
	}

	if err := tx.Commit(); err != nil {
		return model.Space{}, err
	}
	return s.GetSpaceForUser(userID, spaceID)
}

// UpdateSpace allows the space owner (or system admin for global space) to rename/edit description.
func (s *Store) UpdateSpace(actor model.User, spaceID int64, name, description string) (model.Space, error) {
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return sp, err
	}
	if !canManageSpace(actor, sp) {
		return sp, ErrForbidden
	}

	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)
	if name == "" {
		name = sp.Name
	}

	if _, err := s.db.Exec(
		`UPDATE spaces SET name = ?, description = ?, updated_at = ? WHERE id = ?`,
		name, description, time.Now().UTC(), spaceID,
	); err != nil {
		return sp, err
	}
	return s.GetSpaceForUser(actor.ID, spaceID)
}

// DeleteSpace deletes a custom space. Global and personal default spaces are protected.
func (s *Store) DeleteSpace(actor model.User, spaceID int64) error {
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return err
	}
	if sp.IsDefault || sp.Kind == model.SpaceKindGlobal || sp.Kind == model.SpaceKindPersonal {
		return ErrDefaultSpaceProtected
	}
	if !canManageSpace(actor, sp) {
		return ErrForbidden
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Clear last_space_id for any user currently pointing to this deleted space.
	if _, err := tx.Exec(`UPDATE users SET last_space_id = NULL WHERE last_space_id = ?`, spaceID); err != nil {
		return err
	}
	// Delete dishes, units & meal plans belonging to this space.
	if _, err := tx.Exec(`DELETE FROM meal_plans WHERE space_id = ?`, spaceID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM dishes WHERE space_id = ?`, spaceID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM units WHERE space_id = ?`, spaceID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM spaces WHERE id = ?`, spaceID); err != nil {
		return err
	}
	return tx.Commit()
}

// ListSpaceMembers lists all members of a space.
func (s *Store) ListSpaceMembers(spaceID int64) ([]model.SpaceMember, error) {
	rows, err := s.db.Query(
		`SELECT sm.space_id, sm.user_id, u.username, u.display_name, sm.role, sm.joined_at
		 FROM space_members sm
		 JOIN users u ON u.id = sm.user_id
		 WHERE sm.space_id = ?
		 ORDER BY
		   CASE sm.role WHEN 'owner' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END ASC,
		   sm.joined_at ASC`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	members := make([]model.SpaceMember, 0)
	for rows.Next() {
		var m model.SpaceMember
		if err := rows.Scan(&m.SpaceID, &m.UserID, &m.Username, &m.DisplayName, &m.Role, &m.JoinedAt); err != nil {
			return nil, err
		}
		members = append(members, m)
	}
	return members, rows.Err()
}

// UpdateSpaceMemberRole switches a member's role between editor and viewer.
func (s *Store) UpdateSpaceMemberRole(actor model.User, spaceID, targetUserID int64, role string) error {
	if role != model.SpaceRoleEditor && role != model.SpaceRoleViewer {
		return ErrForbidden
	}
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return err
	}
	if !canManageSpace(actor, sp) {
		return ErrForbidden
	}

	var curRole string
	if err := s.db.QueryRow(`SELECT role FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, targetUserID).Scan(&curRole); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if curRole == model.SpaceRoleOwner && sp.Kind != model.SpaceKindGlobal {
		return ErrForbidden
	}
	if targetUserID == actor.ID && curRole == model.SpaceRoleOwner {
		return ErrForbidden
	}

	_, err = s.db.Exec(`UPDATE space_members SET role = ? WHERE space_id = ? AND user_id = ?`, role, spaceID, targetUserID)
	return err
}

// RemoveSpaceMember removes a member (owner removes someone, or a non-owner leaves a custom/shared space).
func (s *Store) RemoveSpaceMember(actor model.User, spaceID, targetUserID int64) error {
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return err
	}

	isSelf := actor.ID == targetUserID
	if isSelf {
		// Cannot leave your own personal default space or global family space.
		if sp.Kind == model.SpaceKindGlobal || (sp.Kind == model.SpaceKindPersonal && sp.OwnerID == actor.ID) {
			return ErrDefaultSpaceProtected
		}
		if sp.MyRole == model.SpaceRoleOwner {
			return ErrForbidden
		}
	} else {
		if !canManageSpace(actor, sp) {
			return ErrForbidden
		}
		if sp.Kind == model.SpaceKindGlobal {
			return ErrDefaultSpaceProtected
		}
		var targetRole string
		if err := s.db.QueryRow(`SELECT role FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, targetUserID).Scan(&targetRole); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if targetRole == model.SpaceRoleOwner {
			return ErrForbidden
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`DELETE FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, targetUserID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	if _, err := tx.Exec(`UPDATE users SET last_space_id = NULL WHERE id = ? AND last_space_id = ?`, targetUserID, spaceID); err != nil {
		return err
	}
	return tx.Commit()
}

// SearchInviteCandidates returns active users (excluding caller) for direct space invitation.
func (s *Store) SearchInviteCandidates(callerID int64, query string) ([]model.UserSummary, error) {
	q := "%" + strings.TrimSpace(query) + "%"
	rows, err := s.db.Query(
		`SELECT id, username, display_name FROM users
		 WHERE disabled = 0 AND id != ?
		   AND (username LIKE ? COLLATE NOCASE OR display_name LIKE ? COLLATE NOCASE)
		 ORDER BY id ASC LIMIT 30`,
		callerID, q, q,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]model.UserSummary, 0)
	for rows.Next() {
		var u model.UserSummary
		if err := rows.Scan(&u.ID, &u.Username, &u.DisplayName); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// CreateDirectSpaceInvitation invites a registered user to a space as editor or viewer.
func (s *Store) CreateDirectSpaceInvitation(actor model.User, spaceID int64, inviteeUsername, role string) (model.SpaceInvitation, error) {
	if role != model.SpaceRoleEditor && role != model.SpaceRoleViewer {
		role = model.SpaceRoleViewer
	}
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return model.SpaceInvitation{}, err
	}
	if !canManageSpace(actor, sp) {
		return model.SpaceInvitation{}, ErrForbidden
	}

	target, err := s.GetUserByUsername(inviteeUsername)
	if err != nil {
		return model.SpaceInvitation{}, ErrNotFound
	}
	if target.Disabled {
		return model.SpaceInvitation{}, ErrNotFound
	}

	// Check if already a member.
	var exists int
	if err := s.db.QueryRow(`SELECT 1 FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, target.ID).Scan(&exists); err == nil {
		return model.SpaceInvitation{}, ErrAlreadyMember
	}

	// Prevent duplicate pending invitation for the same user & space.
	if err := s.db.QueryRow(
		`SELECT 1 FROM space_invitations WHERE space_id = ? AND invitee_user_id = ? AND status = 'pending'`,
		spaceID, target.ID,
	).Scan(&exists); err == nil {
		return model.SpaceInvitation{}, ErrConflict
	}

	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO space_invitations (space_id, invited_by, invitee_user_id, code, role, status, max_uses, used_count, created_at)
		 VALUES (?, ?, ?, NULL, ?, 'pending', 1, 0, ?)`,
		spaceID, actor.ID, target.ID, role, now,
	)
	if err != nil {
		return model.SpaceInvitation{}, err
	}
	id, _ := res.LastInsertId()
	uid := target.ID
	return model.SpaceInvitation{
		ID:            id,
		SpaceID:       spaceID,
		SpaceName:     sp.Name,
		SpaceKind:     sp.Kind,
		InvitedBy:     actor.ID,
		InvitedByName: actor.DisplayName,
		InviteeUserID: &uid,
		InviteeName:   target.DisplayName,
		InviteeUser:   target.Username,
		Role:          role,
		Status:        model.SpaceInvitePending,
		MaxUses:       1,
		CreatedAt:     now,
	}, nil
}

// CreateLinkSpaceInvitation creates a shareable invite link/code for a space with chosen role.
func (s *Store) CreateLinkSpaceInvitation(actor model.User, spaceID int64, role string, maxUses, expiresInDays int) (model.SpaceInvitation, error) {
	if role != model.SpaceRoleEditor && role != model.SpaceRoleViewer {
		role = model.SpaceRoleViewer
	}
	if maxUses < 0 {
		maxUses = 1
	}
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return model.SpaceInvitation{}, err
	}
	if !canManageSpace(actor, sp) {
		return model.SpaceInvitation{}, ErrForbidden
	}

	code, err := auth.GenerateInviteCode()
	if err != nil {
		return model.SpaceInvitation{}, err
	}
	var expiresAt *time.Time
	if expiresInDays > 0 {
		t := time.Now().UTC().Add(time.Duration(expiresInDays) * 24 * time.Hour)
		expiresAt = &t
	}
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO space_invitations (space_id, invited_by, invitee_user_id, code, role, status, max_uses, used_count, expires_at, created_at)
		 VALUES (?, ?, NULL, ?, ?, 'pending', ?, 0, ?, ?)`,
		spaceID, actor.ID, code, role, maxUses, expiresAt, now,
	)
	if err != nil {
		return model.SpaceInvitation{}, err
	}
	id, _ := res.LastInsertId()
	return model.SpaceInvitation{
		ID:            id,
		SpaceID:       spaceID,
		SpaceName:     sp.Name,
		SpaceKind:     sp.Kind,
		InvitedBy:     actor.ID,
		InvitedByName: actor.DisplayName,
		Code:          code,
		Role:          role,
		Status:        model.SpaceInvitePending,
		MaxUses:       maxUses,
		UsedCount:     0,
		ExpiresAt:     expiresAt,
		CreatedAt:     now,
	}, nil
}

// ListSpaceInvitations returns active/recent invitations for a space (owner/admin only).
func (s *Store) ListSpaceInvitations(actor model.User, spaceID int64) ([]model.SpaceInvitation, error) {
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return nil, err
	}
	if !canManageSpace(actor, sp) {
		return []model.SpaceInvitation{}, nil
	}

	rows, err := s.db.Query(
		`SELECT si.id, si.space_id, sp.name, sp.kind, si.invited_by, COALESCE(inv.display_name, inv.username),
		        si.invitee_user_id, COALESCE(tgt.display_name, ''), COALESCE(tgt.username, ''),
		        COALESCE(si.code, ''), si.role, si.status, si.max_uses, si.used_count, si.expires_at, si.created_at
		 FROM space_invitations si
		 JOIN spaces sp ON sp.id = si.space_id
		 JOIN users inv ON inv.id = si.invited_by
		 LEFT JOIN users tgt ON tgt.id = si.invitee_user_id
		 WHERE si.space_id = ?
		 ORDER BY si.id DESC
		 LIMIT 50`,
		spaceID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanSpaceInvitations(rows)
}

// ListIncomingSpaceInvitations returns pending direct invitations addressed to userID.
func (s *Store) ListIncomingSpaceInvitations(userID int64) ([]model.SpaceInvitation, error) {
	rows, err := s.db.Query(
		`SELECT si.id, si.space_id, sp.name, sp.kind, si.invited_by, COALESCE(inv.display_name, inv.username),
		        si.invitee_user_id, COALESCE(tgt.display_name, ''), COALESCE(tgt.username, ''),
		        COALESCE(si.code, ''), si.role, si.status, si.max_uses, si.used_count, si.expires_at, si.created_at
		 FROM space_invitations si
		 JOIN spaces sp ON sp.id = si.space_id
		 JOIN users inv ON inv.id = si.invited_by
		 LEFT JOIN users tgt ON tgt.id = si.invitee_user_id
		 WHERE si.invitee_user_id = ? AND si.status = 'pending'
		 ORDER BY si.id DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanSpaceInvitations(rows)
}

// RevokeSpaceInvitation revokes/deletes a space invitation.
func (s *Store) RevokeSpaceInvitation(actor model.User, spaceID, invID int64) error {
	sp, err := s.GetSpaceForUser(actor.ID, spaceID)
	if err != nil {
		return err
	}
	if !canManageSpace(actor, sp) {
		return ErrForbidden
	}
	res, err := s.db.Exec(`DELETE FROM space_invitations WHERE id = ? AND space_id = ?`, invID, spaceID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RespondDirectSpaceInvitation lets the invitee accept or decline a pending direct invitation.
func (s *Store) RespondDirectSpaceInvitation(userID, invID int64, accept bool) (model.Space, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return model.Space{}, err
	}
	defer tx.Rollback()

	var spaceID int64
	var role, status string
	err = tx.QueryRow(
		`SELECT space_id, role, status FROM space_invitations WHERE id = ? AND invitee_user_id = ?`,
		invID, userID,
	).Scan(&spaceID, &role, &status)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return model.Space{}, ErrNotFound
		}
		return model.Space{}, err
	}
	if status != model.SpaceInvitePending {
		return model.Space{}, ErrInviteInvalid
	}

	now := time.Now().UTC()
	if !accept {
		if _, err := tx.Exec(`UPDATE space_invitations SET status = 'declined' WHERE id = ?`, invID); err != nil {
			return model.Space{}, err
		}
		return model.Space{}, tx.Commit()
	}

	if _, err := tx.Exec(
		`INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(space_id, user_id) DO UPDATE SET role = excluded.role`,
		spaceID, userID, role, now,
	); err != nil {
		return model.Space{}, err
	}
	if _, err := tx.Exec(`UPDATE space_invitations SET status = 'accepted', used_count = used_count + 1 WHERE id = ?`, invID); err != nil {
		return model.Space{}, err
	}
	if _, err := tx.Exec(`UPDATE users SET last_space_id = ?, updated_at = ? WHERE id = ?`, spaceID, now, userID); err != nil {
		return model.Space{}, err
	}
	if err := tx.Commit(); err != nil {
		return model.Space{}, err
	}
	return s.GetSpaceForUser(userID, spaceID)
}

// JoinSpaceByCode lets any authenticated user join a space via a valid shareable code.
func (s *Store) JoinSpaceByCode(userID int64, rawCode string) (model.Space, error) {
	code := strings.TrimSpace(strings.ToUpper(rawCode))
	if code == "" {
		return model.Space{}, ErrInviteInvalid
	}

	tx, err := s.db.Begin()
	if err != nil {
		return model.Space{}, err
	}
	defer tx.Rollback()

	var invID, spaceID int64
	var role, status string
	var maxUses, usedCount int
	var expires sql.NullTime
	err = tx.QueryRow(
		`SELECT id, space_id, role, status, max_uses, used_count, expires_at
		 FROM space_invitations WHERE code = ?`,
		code,
	).Scan(&invID, &spaceID, &role, &status, &maxUses, &usedCount, &expires)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return model.Space{}, ErrInviteInvalid
		}
		return model.Space{}, err
	}
	if status != model.SpaceInvitePending {
		return model.Space{}, ErrInviteInvalid
	}
	if maxUses > 0 && usedCount >= maxUses {
		return model.Space{}, ErrInviteInvalid
	}
	if expires.Valid && time.Now().UTC().After(expires.Time) {
		return model.Space{}, ErrInviteInvalid
	}

	now := time.Now().UTC()
	var existingRole string
	err = tx.QueryRow(`SELECT role FROM space_members WHERE space_id = ? AND user_id = ?`, spaceID, userID).Scan(&existingRole)
	if err == nil {
		// Already a member: if current role is viewer and invite grants editor, upgrade it; otherwise just switch to it.
		if existingRole == model.SpaceRoleViewer && role == model.SpaceRoleEditor {
			if _, err := tx.Exec(`UPDATE space_members SET role = ? WHERE space_id = ? AND user_id = ?`, role, spaceID, userID); err != nil {
				return model.Space{}, err
			}
			if _, err := tx.Exec(`UPDATE space_invitations SET used_count = used_count + 1 WHERE id = ?`, invID); err != nil {
				return model.Space{}, err
			}
		}
	} else if errors.Is(err, sql.ErrNoRows) {
		if _, err := tx.Exec(
			`INSERT INTO space_members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)`,
			spaceID, userID, role, now,
		); err != nil {
			return model.Space{}, err
		}
		if _, err := tx.Exec(`UPDATE space_invitations SET used_count = used_count + 1 WHERE id = ?`, invID); err != nil {
			return model.Space{}, err
		}
	} else {
		return model.Space{}, err
	}

	if _, err := tx.Exec(`UPDATE users SET last_space_id = ?, updated_at = ? WHERE id = ?`, spaceID, now, userID); err != nil {
		return model.Space{}, err
	}
	if err := tx.Commit(); err != nil {
		return model.Space{}, err
	}
	return s.GetSpaceForUser(userID, spaceID)
}

func canManageSpace(actor model.User, sp model.Space) bool {
	if sp.MyRole == model.SpaceRoleOwner {
		return true
	}
	if sp.Kind == model.SpaceKindGlobal && actor.Role == model.RoleAdmin {
		return true
	}
	return false
}

func scanSpaceInvitations(rows *sql.Rows) ([]model.SpaceInvitation, error) {
	out := make([]model.SpaceInvitation, 0)
	for rows.Next() {
		var inv model.SpaceInvitation
		var inviteeID sql.NullInt64
		var expires sql.NullTime
		if err := rows.Scan(
			&inv.ID, &inv.SpaceID, &inv.SpaceName, &inv.SpaceKind, &inv.InvitedBy, &inv.InvitedByName,
			&inviteeID, &inv.InviteeName, &inv.InviteeUser, &inv.Code, &inv.Role, &inv.Status,
			&inv.MaxUses, &inv.UsedCount, &expires, &inv.CreatedAt,
		); err != nil {
			return nil, err
		}
		if inviteeID.Valid {
			v := inviteeID.Int64
			inv.InviteeUserID = &v
		}
		if expires.Valid {
			t := expires.Time
			inv.ExpiresAt = &t
		}
		out = append(out, inv)
	}
	return out, rows.Err()
}
