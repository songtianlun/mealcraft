package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/songtianlun/mealcraft/internal/auth"
	"github.com/songtianlun/mealcraft/internal/handler"
	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/s3client"
	"github.com/songtianlun/mealcraft/internal/store"
)

func TestS3ConfigUploadDishPhotoAndMealLogs(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer st.Close()

	secret, _ := st.EnsureJWTSecret("")
	srv := handler.NewServer(st, auth.NewManager(secret), false, "test")

	var lastUploadedKey string
	var lastTestedSecret string
	srv.SetS3Handlers(
		func(_ context.Context, cfg model.S3Config, key, contentType string, data []byte) (s3client.UploadResult, error) {
			lastUploadedKey = key
			return s3client.UploadResult{
				Key:         key,
				URL:         s3client.PublicURL(cfg, key),
				ContentType: contentType,
				Size:        int64(len(data)),
			}, nil
		},
		func(_ context.Context, cfg model.S3Config) error {
			lastTestedSecret = cfg.SecretKey
			return nil
		},
	)

	// 1. Register admin.
	rec := doJSON(t, srv, "POST", "/api/auth/register", "", map[string]string{
		"username":     "chef",
		"display_name": "小厨",
		"password":     "password123",
	})
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&authResp)
	token := authResp.Token

	// Upload should be disabled initially.
	rec = doJSON(t, srv, "GET", "/api/uploads/status", token, nil)
	if !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("expected uploads disabled initially, got %s", rec.Body.String())
	}

	// 2. Save S3 + CDN config.
	rec = doJSON(t, srv, "PUT", "/api/admin/s3", token, map[string]any{
		"enabled":    true,
		"endpoint":   "https://r2.example.com",
		"region":     "auto",
		"bucket":     "mealcraft-media",
		"access_key": "AKIA_TEST",
		"secret_key": "SECRET_KEY_VALUE",
		"key_prefix": "mc",
		"cdn_url":    "https://cdn.frytea.com",
		"path_style": true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update s3: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "SECRET_KEY_VALUE") {
		t.Fatalf("S3 secret key leaked in response: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"has_secret_key":true`) {
		t.Fatalf("expected has_secret_key=true, got %s", rec.Body.String())
	}

	// Update without secret_key should preserve stored secret.
	rec = doJSON(t, srv, "PUT", "/api/admin/s3", token, map[string]any{
		"enabled":    true,
		"endpoint":   "https://r2.example.com",
		"region":     "auto",
		"bucket":     "mealcraft-media",
		"access_key": "AKIA_TEST",
		"secret_key": "",
		"key_prefix": "mc",
		"cdn_url":    "https://cdn.frytea.com",
		"path_style": true,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update s3 keeping secret: %d %s", rec.Code, rec.Body.String())
	}

	// Test S3 endpoint uses preserved secret.
	rec = doJSON(t, srv, "POST", "/api/admin/s3/test", token, map[string]any{})
	if rec.Code != http.StatusOK || lastTestedSecret != "SECRET_KEY_VALUE" {
		t.Fatalf("test s3 failed: code=%d secret=%q body=%s", rec.Code, lastTestedSecret, rec.Body.String())
	}

	// 3. Upload a valid minimal PNG and reject a non-image payload.
	minimalPNG := []byte{
		0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
		0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
		0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
		0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
		0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
		0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
		0x42, 0x60, 0x82,
	}

	uploadMultipart := func(filename string, payload []byte, scope string) *httptest.ResponseRecorder {
		var body bytes.Buffer
		w := multipart.NewWriter(&body)
		_ = w.WriteField("scope", scope)
		fw, _ := w.CreateFormFile("file", filename)
		_, _ = fw.Write(payload)
		_ = w.Close()

		req := httptest.NewRequest(http.MethodPost, "/api/uploads/image", &body)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", w.FormDataContentType())
		rr := httptest.NewRecorder()
		srv.ServeHTTP(rr, req)
		return rr
	}

	badRec := uploadMultipart("xss.html", []byte("<html><script>alert(1)</script></html>"), "dishes")
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 rejecting non-image upload, got %d %s", badRec.Code, badRec.Body.String())
	}

	okRec := uploadMultipart("dish.png", minimalPNG, "dishes")
	if okRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 uploading png, got %d %s", okRec.Code, okRec.Body.String())
	}
	var upRes s3client.UploadResult
	_ = json.NewDecoder(okRec.Body).Decode(&upRes)
	if !strings.HasPrefix(upRes.URL, "https://cdn.frytea.com/mc/dishes/") || !strings.HasSuffix(upRes.URL, ".png") {
		t.Fatalf("unexpected CDN upload URL: %+v (key=%s)", upRes, lastUploadedKey)
	}

	// 4. Create dish with image_url and verify persistence.
	rec = doJSON(t, srv, "POST", "/api/dishes", token, model.Dish{
		Name:      "红烧肉",
		Category:  "荤菜",
		MealTypes: []string{model.MealDinner},
		ImageURL:  upRes.URL,
		Ingredients: []model.DishIngredient{
			{Name: "五花肉", Kind: model.KindIngredient, Quantity: 500, Unit: "g"},
		},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create dish with photo: %d %s", rec.Code, rec.Body.String())
	}
	var dishResp struct {
		Dish model.Dish `json:"dish"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&dishResp)
	if dishResp.Dish.ImageURL != upRes.URL {
		t.Fatalf("expected persisted dish image_url %q, got %q", upRes.URL, dishResp.Dish.ImageURL)
	}

	// 5. Daily meal logs CRUD + photos + calendar counts.
	rec = doJSON(t, srv, "POST", "/api/meal-logs", token, model.MealLog{
		LogDate:  "2026-12-03",
		MealType: model.MealDinner,
		Title:    "红烧肉、蒜蓉青菜",
		DishIDs:  []int64{dishResp.Dish.ID},
		Notes:    "肥而不腻，超下饭",
		Images:   []string{upRes.URL},
		EatenAt:  "19:15",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create meal log: %d %s", rec.Code, rec.Body.String())
	}
	var logResp struct {
		Log model.MealLog `json:"log"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&logResp)
	if logResp.Log.ID == 0 || logResp.Log.AuthorName != "小厨" || len(logResp.Log.Images) != 1 {
		t.Fatalf("unexpected created meal log: %+v", logResp.Log)
	}

	// List by date + counts range.
	rec = doJSON(t, srv, "GET", "/api/meal-logs?date=2026-12-03&count_from=2026-12-01&count_to=2026-12-07", token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list meal logs: %d %s", rec.Code, rec.Body.String())
	}
	var listResp struct {
		Logs   []model.MealLog `json:"logs"`
		Counts map[string]int  `json:"counts"`
	}
	_ = json.NewDecoder(rec.Body).Decode(&listResp)
	if len(listResp.Logs) != 1 || listResp.Counts["2026-12-03"] != 1 {
		t.Fatalf("unexpected meal logs list: %+v", listResp)
	}

	// Update meal log.
	rec = doJSON(t, srv, "PUT", "/api/meal-logs/"+strconv.FormatInt(logResp.Log.ID, 10), token, model.MealLog{
		LogDate:  "2026-12-03",
		MealType: model.MealDinner,
		Title:    "红烧肉配米饭",
		Notes:    "光盘！",
		Images:   []string{upRes.URL},
		EatenAt:  "19:20",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("update meal log: %d %s", rec.Code, rec.Body.String())
	}

	// Delete meal log.
	rec = doJSON(t, srv, "DELETE", "/api/meal-logs/"+strconv.FormatInt(logResp.Log.ID, 10), token, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete meal log: %d %s", rec.Code, rec.Body.String())
	}
}
