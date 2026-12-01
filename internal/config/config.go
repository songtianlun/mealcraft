package config

import (
	"flag"
	"os"
)

// Config holds runtime settings loaded from environment variables and CLI flags.
type Config struct {
	Addr         string
	DataDir      string
	JWTSecret    string
	SecureCookie bool
}

// Load reads configuration from environment variables with optional flag overrides.
func Load(args []string) Config {
	cfg := Config{
		Addr:         envOr("MEALCRAFT_ADDR", ":8090"),
		DataDir:      envOr("MEALCRAFT_DATA_DIR", "./data"),
		JWTSecret:    os.Getenv("MEALCRAFT_JWT_SECRET"),
		SecureCookie: os.Getenv("MEALCRAFT_SECURE_COOKIE") == "true" || os.Getenv("MEALCRAFT_SECURE_COOKIE") == "1",
	}

	fs := flag.NewFlagSet("mealcraft", flag.ContinueOnError)
	fs.StringVar(&cfg.Addr, "http", cfg.Addr, "HTTP listen address (e.g. :8090 or 0.0.0.0:8090)")
	fs.StringVar(&cfg.DataDir, "data", cfg.DataDir, "Directory for SQLite database storage")
	fs.StringVar(&cfg.JWTSecret, "jwt-secret", cfg.JWTSecret, "Optional JWT signing secret (auto-generated and stored if empty)")
	fs.BoolVar(&cfg.SecureCookie, "secure-cookie", cfg.SecureCookie, "Set Secure flag on auth cookies")
	_ = fs.Parse(args)

	return cfg
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
