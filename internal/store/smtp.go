package store

import (
	"strconv"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
)

var smtpSettingKeys = []string{
	"smtp_enabled",
	"smtp_host",
	"smtp_port",
	"smtp_encryption",
	"smtp_username",
	"smtp_password",
	"smtp_from_email",
	"smtp_from_name",
	"smtp_site_url",
}

// GetSMTPConfig retrieves the persisted SMTP configuration from settings.
func (s *Store) GetSMTPConfig() (model.SMTPConfig, error) {
	rows, err := s.db.Query(
		`SELECT key, value FROM settings WHERE key IN (
			'smtp_enabled','smtp_host','smtp_port','smtp_encryption',
			'smtp_username','smtp_password','smtp_from_email','smtp_from_name','smtp_site_url'
		)`,
	)
	if err != nil {
		return model.SMTPConfig{}, err
	}
	defer rows.Close()

	cfg := model.SMTPConfig{
		Enabled:    false,
		Port:       465,
		Encryption: "ssl",
		FromName:   "MealCraft",
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return cfg, err
		}
		switch k {
		case "smtp_enabled":
			cfg.Enabled = v == "true"
		case "smtp_host":
			cfg.Host = strings.TrimSpace(v)
		case "smtp_port":
			if p, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && p > 0 && p <= 65535 {
				cfg.Port = p
			}
		case "smtp_encryption":
			cfg.Encryption = normalizeSMTPEncryption(v)
		case "smtp_username":
			cfg.Username = strings.TrimSpace(v)
		case "smtp_password":
			cfg.Password = v
		case "smtp_from_email":
			cfg.FromEmail = strings.TrimSpace(v)
		case "smtp_from_name":
			if strings.TrimSpace(v) != "" {
				cfg.FromName = strings.TrimSpace(v)
			}
		case "smtp_site_url":
			cfg.SiteURL = strings.TrimRight(strings.TrimSpace(v), "/")
		}
	}
	return cfg, rows.Err()
}

// UpdateSMTPConfig persists SMTP configuration. If keepExistingPassword is true and cfg.Password
// is empty, the previously stored password is preserved.
func (s *Store) UpdateSMTPConfig(cfg model.SMTPConfig, clearPassword bool) (model.SMTPConfig, error) {
	existing, err := s.GetSMTPConfig()
	if err != nil {
		return model.SMTPConfig{}, err
	}

	next := model.SMTPConfig{
		Enabled:    cfg.Enabled,
		Host:       strings.TrimSpace(cfg.Host),
		Port:       cfg.Port,
		Encryption: normalizeSMTPEncryption(cfg.Encryption),
		Username:   strings.TrimSpace(cfg.Username),
		Password:   cfg.Password,
		FromEmail:  strings.TrimSpace(cfg.FromEmail),
		FromName:   strings.TrimSpace(cfg.FromName),
		SiteURL:    strings.TrimRight(strings.TrimSpace(cfg.SiteURL), "/"),
	}
	if next.Port <= 0 || next.Port > 65535 {
		if next.Encryption == "ssl" {
			next.Port = 465
		} else if next.Encryption == "starttls" {
			next.Port = 587
		} else {
			next.Port = 25
		}
	}
	if next.FromName == "" {
		next.FromName = "MealCraft"
	}
	if next.Password == "" && !clearPassword {
		next.Password = existing.Password
	}
	if clearPassword {
		next.Password = ""
	}

	enabledStr := "false"
	if next.Enabled {
		enabledStr = "true"
	}

	pairs := map[string]string{
		"smtp_enabled":    enabledStr,
		"smtp_host":       next.Host,
		"smtp_port":       strconv.Itoa(next.Port),
		"smtp_encryption": next.Encryption,
		"smtp_username":   next.Username,
		"smtp_password":   next.Password,
		"smtp_from_email": next.FromEmail,
		"smtp_from_name":  next.FromName,
		"smtp_site_url":   next.SiteURL,
	}

	tx, err := s.db.Begin()
	if err != nil {
		return model.SMTPConfig{}, err
	}
	defer tx.Rollback()

	for _, k := range smtpSettingKeys {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, k, pairs[k]); err != nil {
			return model.SMTPConfig{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return model.SMTPConfig{}, err
	}
	return next, nil
}

// SMTPView converts a full SMTPConfig into a frontend-safe view without exposing Password.
func SMTPView(cfg model.SMTPConfig) model.SMTPConfigView {
	return model.SMTPConfigView{
		Enabled:     cfg.Enabled,
		Host:        cfg.Host,
		Port:        cfg.Port,
		Encryption:  cfg.Encryption,
		Username:    cfg.Username,
		HasPassword: cfg.Password != "",
		FromEmail:   cfg.FromEmail,
		FromName:    cfg.FromName,
		SiteURL:     cfg.SiteURL,
	}
}

func normalizeSMTPEncryption(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "ssl", "tls", "smtps":
		return "ssl"
	case "starttls":
		return "starttls"
	case "none", "plain":
		return "none"
	default:
		return "ssl"
	}
}
