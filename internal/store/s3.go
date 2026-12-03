package store

import (
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
)

var s3SettingKeys = []string{
	"s3_enabled",
	"s3_endpoint",
	"s3_region",
	"s3_bucket",
	"s3_access_key",
	"s3_secret_key",
	"s3_key_prefix",
	"s3_cdn_url",
	"s3_path_style",
}

// GetS3Config loads persisted S3 + CDN configuration from settings.
func (s *Store) GetS3Config() (model.S3Config, error) {
	rows, err := s.db.Query(
		`SELECT key, value FROM settings WHERE key IN (
			's3_enabled','s3_endpoint','s3_region','s3_bucket',
			's3_access_key','s3_secret_key','s3_key_prefix','s3_cdn_url','s3_path_style'
		)`,
	)
	if err != nil {
		return model.S3Config{}, err
	}
	defer rows.Close()

	cfg := model.S3Config{
		Enabled:   false,
		Region:    "auto",
		KeyPrefix: "mealcraft",
		PathStyle: true,
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return cfg, err
		}
		switch k {
		case "s3_enabled":
			cfg.Enabled = v == "true"
		case "s3_endpoint":
			cfg.Endpoint = strings.TrimRight(strings.TrimSpace(v), "/")
		case "s3_region":
			if strings.TrimSpace(v) != "" {
				cfg.Region = strings.TrimSpace(v)
			}
		case "s3_bucket":
			cfg.Bucket = strings.Trim(strings.TrimSpace(v), "/")
		case "s3_access_key":
			cfg.AccessKey = strings.TrimSpace(v)
		case "s3_secret_key":
			cfg.SecretKey = v
		case "s3_key_prefix":
			cfg.KeyPrefix = strings.Trim(strings.TrimSpace(v), "/")
		case "s3_cdn_url":
			cfg.CDNURL = strings.TrimRight(strings.TrimSpace(v), "/")
		case "s3_path_style":
			cfg.PathStyle = v != "false"
		}
	}
	return cfg, rows.Err()
}

// UpdateS3Config persists S3 configuration, preserving existing SecretKey when cfg.SecretKey is empty.
func (s *Store) UpdateS3Config(cfg model.S3Config, clearSecret bool) (model.S3Config, error) {
	existing, err := s.GetS3Config()
	if err != nil {
		return model.S3Config{}, err
	}

	next := model.S3Config{
		Enabled:   cfg.Enabled,
		Endpoint:  strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/"),
		Region:    strings.TrimSpace(cfg.Region),
		Bucket:    strings.Trim(strings.TrimSpace(cfg.Bucket), "/"),
		AccessKey: strings.TrimSpace(cfg.AccessKey),
		SecretKey: cfg.SecretKey,
		KeyPrefix: strings.Trim(strings.TrimSpace(cfg.KeyPrefix), "/"),
		CDNURL:    strings.TrimRight(strings.TrimSpace(cfg.CDNURL), "/"),
		PathStyle: cfg.PathStyle,
	}
	if next.Region == "" {
		next.Region = "auto"
	}
	if next.SecretKey == "" && !clearSecret {
		next.SecretKey = existing.SecretKey
	}
	if clearSecret {
		next.SecretKey = ""
	}

	boolStr := func(b bool) string {
		if b {
			return "true"
		}
		return "false"
	}

	pairs := map[string]string{
		"s3_enabled":    boolStr(next.Enabled),
		"s3_endpoint":   next.Endpoint,
		"s3_region":     next.Region,
		"s3_bucket":     next.Bucket,
		"s3_access_key": next.AccessKey,
		"s3_secret_key": next.SecretKey,
		"s3_key_prefix": next.KeyPrefix,
		"s3_cdn_url":    next.CDNURL,
		"s3_path_style": boolStr(next.PathStyle),
	}

	tx, err := s.db.Begin()
	if err != nil {
		return model.S3Config{}, err
	}
	defer tx.Rollback()

	for _, k := range s3SettingKeys {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, k, pairs[k]); err != nil {
			return model.S3Config{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return model.S3Config{}, err
	}
	return next, nil
}

// S3View converts S3Config into a frontend-safe view without exposing SecretKey.
func S3View(cfg model.S3Config) model.S3ConfigView {
	return model.S3ConfigView{
		Enabled:      cfg.Enabled,
		Endpoint:     cfg.Endpoint,
		Region:       cfg.Region,
		Bucket:       cfg.Bucket,
		AccessKey:    cfg.AccessKey,
		HasSecretKey: cfg.SecretKey != "",
		KeyPrefix:    cfg.KeyPrefix,
		CDNURL:       cfg.CDNURL,
		PathStyle:    cfg.PathStyle,
	}
}
