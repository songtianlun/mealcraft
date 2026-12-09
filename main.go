package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // embed zoneinfo so TZ works even without system tzdata

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/config"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/store"
)

// Version is injected at build time via -ldflags.
var Version = "dev"

func main() {
	args := os.Args[1:]
	if len(args) > 0 && args[0] == "serve" {
		args = args[1:]
	}
	cfg := config.Load(args)

	st, err := store.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("failed to open sqlite store: %v", err)
	}
	defer st.Close()

	jwtSecret, err := st.EnsureJWTSecret(cfg.JWTSecret)
	if err != nil {
		log.Fatalf("failed to load jwt secret: %v", err)
	}

	srv := handler.NewServer(st, auth.NewManager(jwtSecret), cfg.SecureCookie, Version)

	schedCtx, stopScheduler := context.WithCancel(context.Background())
	defer stopScheduler()
	srv.Notifier().Start(schedCtx, 0)
	httpServer := &http.Server{
		Addr:              cfg.Addr,
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("MealCraft %s listening on %s (data dir: %s)", Version, cfg.Addr, cfg.DataDir)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case err := <-errCh:
		log.Fatalf("server error: %v", err)
	case sig := <-sigCh:
		log.Printf("received signal %s, shutting down...", sig)
		stopScheduler()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(ctx); err != nil {
			log.Printf("graceful shutdown error: %v", err)
		}
	}
}
