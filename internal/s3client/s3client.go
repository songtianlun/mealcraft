package s3client

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/songtianlun/mealcraft/internal/model"
)

// UploadResult describes an uploaded object in S3/CDN.
type UploadResult struct {
	Key         string `json:"key"`
	URL         string `json:"url"`
	ContentType string `json:"content_type"`
	Size        int64  `json:"size"`
}

// Uploader uploads binary payloads to an S3-compatible bucket.
type Uploader func(ctx context.Context, cfg model.S3Config, key, contentType string, data []byte) (UploadResult, error)

// Tester verifies that the provided S3 configuration can write and clean up an object.
type Tester func(ctx context.Context, cfg model.S3Config) error

var defaultHTTPClient = &http.Client{Timeout: 30 * time.Second}

// IsConfigured reports whether minimum S3 fields are present.
func IsConfigured(cfg model.S3Config) bool {
	return strings.TrimSpace(cfg.Endpoint) != "" &&
		strings.TrimSpace(cfg.Bucket) != "" &&
		strings.TrimSpace(cfg.AccessKey) != "" &&
		strings.TrimSpace(cfg.SecretKey) != ""
}

// IsReady reports whether S3 uploads are enabled and configured.
func IsReady(cfg model.S3Config) bool {
	return cfg.Enabled && IsConfigured(cfg)
}

// BuildObjectKey constructs a clean date-partitioned object key under cfg.KeyPrefix.
func BuildObjectKey(cfg model.S3Config, scope, ext string) string {
	now := time.Now().UTC()
	prefix := strings.Trim(strings.TrimSpace(cfg.KeyPrefix), "/")
	cleanScope := strings.Trim(strings.TrimSpace(scope), "/")
	if cleanScope != "dishes" && cleanScope != "logs" {
		cleanScope = "uploads"
	}
	cleanExt := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ext), "."))
	if cleanExt == "" {
		cleanExt = "jpg"
	}
	fileName := fmt.Sprintf("%s.%s", strings.ReplaceAll(uuid.NewString(), "-", ""), cleanExt)
	parts := make([]string, 0, 5)
	if prefix != "" {
		parts = append(parts, prefix)
	}
	parts = append(parts, cleanScope, now.Format("2006"), now.Format("01"), fileName)
	return strings.Join(parts, "/")
}

// PublicURL returns the public URL for key (preferring CDN URL when configured).
func PublicURL(cfg model.S3Config, key string) string {
	cleanKey := strings.TrimLeft(key, "/")
	if cdn := strings.TrimRight(strings.TrimSpace(cfg.CDNURL), "/"); cdn != "" {
		return cdn + "/" + encodeURIPath(cleanKey)
	}
	reqURL, err := objectEndpointURL(cfg, cleanKey)
	if err != nil {
		return cleanKey
	}
	return reqURL.String()
}

// PutObject uploads data to S3 using AWS Signature Version 4.
func PutObject(ctx context.Context, cfg model.S3Config, key, contentType string, data []byte) (UploadResult, error) {
	if !IsConfigured(cfg) {
		return UploadResult{}, errors.New("S3 配置不完整，请填写 Endpoint、Bucket、AccessKey 和 SecretKey")
	}
	cleanKey := strings.TrimLeft(key, "/")
	targetURL, err := objectEndpointURL(cfg, cleanKey)
	if err != nil {
		return UploadResult{}, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPut, targetURL.String(), bytes.NewReader(data))
	if err != nil {
		return UploadResult{}, fmt.Errorf("构造上传请求失败: %w", err)
	}
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/octet-stream"
	}
	req.ContentLength = int64(len(data))
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Cache-Control", "public, max-age=31536000, immutable")

	signV4(req, cfg, data, time.Now().UTC())

	resp, err := defaultHTTPClient.Do(req)
	if err != nil {
		return UploadResult{}, fmt.Errorf("连接 S3 上传失败: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return UploadResult{}, fmt.Errorf("S3 返回错误 HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	return UploadResult{
		Key:         cleanKey,
		URL:         PublicURL(cfg, cleanKey),
		ContentType: contentType,
		Size:        int64(len(data)),
	}, nil
}

// DeleteObject removes an object from S3 using AWS Signature Version 4.
func DeleteObject(ctx context.Context, cfg model.S3Config, key string) error {
	if !IsConfigured(cfg) {
		return errors.New("S3 配置不完整")
	}
	cleanKey := strings.TrimLeft(key, "/")
	targetURL, err := objectEndpointURL(cfg, cleanKey)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, targetURL.String(), nil)
	if err != nil {
		return err
	}
	signV4(req, cfg, nil, time.Now().UTC())

	resp, err := defaultHTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 || resp.StatusCode == http.StatusNotFound {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
	return fmt.Errorf("S3 删除失败 HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
}

// TestConnection verifies credentials and bucket write permissions by putting and deleting a tiny probe file.
func TestConnection(ctx context.Context, cfg model.S3Config) error {
	if !IsConfigured(cfg) {
		return errors.New("请填写完整的 Endpoint、Bucket、AccessKey 和 SecretKey")
	}
	prefix := strings.Trim(strings.TrimSpace(cfg.KeyPrefix), "/")
	probeKey := ".mealcraft-probe-" + strings.ReplaceAll(uuid.NewString(), "-", "") + ".txt"
	if prefix != "" {
		probeKey = prefix + "/" + probeKey
	}
	if _, err := PutObject(ctx, cfg, probeKey, "text/plain; charset=utf-8", []byte("mealcraft s3 probe")); err != nil {
		return err
	}
	_ = DeleteObject(ctx, cfg, probeKey)
	return nil
}

func objectEndpointURL(cfg model.S3Config, key string) (*url.URL, error) {
	rawEndpoint := strings.TrimSpace(cfg.Endpoint)
	if rawEndpoint == "" {
		return nil, errors.New("S3 Endpoint 不能为空")
	}
	if !strings.HasPrefix(rawEndpoint, "http://") && !strings.HasPrefix(rawEndpoint, "https://") {
		rawEndpoint = "https://" + rawEndpoint
	}
	u, err := url.Parse(rawEndpoint)
	if err != nil || u.Host == "" {
		return nil, errors.New("S3 Endpoint 地址格式无效")
	}

	bucket := strings.Trim(strings.TrimSpace(cfg.Bucket), "/")
	if bucket == "" {
		return nil, errors.New("Bucket 名称不能为空")
	}
	cleanKey := strings.TrimLeft(key, "/")
	basePath := strings.TrimRight(u.Path, "/")

	if cfg.PathStyle {
		u.Path = basePath + "/" + bucket + "/" + cleanKey
		u.RawPath = basePath + "/" + encodeURIComponent(bucket) + "/" + encodeURIPath(cleanKey)
	} else {
		u.Host = bucket + "." + u.Host
		u.Path = basePath + "/" + cleanKey
		u.RawPath = basePath + "/" + encodeURIPath(cleanKey)
	}
	return u, nil
}

func signV4(req *http.Request, cfg model.S3Config, payload []byte, now time.Time) {
	region := strings.TrimSpace(cfg.Region)
	if region == "" {
		region = "auto"
	}
	amzDate := now.UTC().Format("20060102T150405Z")
	dateStamp := now.UTC().Format("20060102")

	payloadHash := sha256Hex(payload)
	req.Header.Set("Host", req.URL.Host)
	req.Header.Set("X-Amz-Date", amzDate)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)

	canonicalURI := req.URL.EscapedPath()
	if canonicalURI == "" {
		canonicalURI = "/"
	}
	canonicalQuery := req.URL.Query().Encode()

	// Collect headers to sign.
	headerMap := map[string]string{
		"host":                 req.URL.Host,
		"x-amz-content-sha256": payloadHash,
		"x-amz-date":           amzDate,
	}
	if ct := strings.TrimSpace(req.Header.Get("Content-Type")); ct != "" {
		headerMap["content-type"] = ct
	}
	if cc := strings.TrimSpace(req.Header.Get("Cache-Control")); cc != "" {
		headerMap["cache-control"] = cc
	}

	keys := make([]string, 0, len(headerMap))
	for k := range headerMap {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var canonicalHeaders strings.Builder
	for _, k := range keys {
		canonicalHeaders.WriteString(k)
		canonicalHeaders.WriteByte(':')
		canonicalHeaders.WriteString(strings.TrimSpace(headerMap[k]))
		canonicalHeaders.WriteByte('\n')
	}
	signedHeaders := strings.Join(keys, ";")

	canonicalRequest := strings.Join([]string{
		req.Method,
		canonicalURI,
		canonicalQuery,
		canonicalHeaders.String(),
		signedHeaders,
		payloadHash,
	}, "\n")

	credentialScope := fmt.Sprintf("%s/%s/s3/aws4_request", dateStamp, region)
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256",
		amzDate,
		credentialScope,
		sha256Hex([]byte(canonicalRequest)),
	}, "\n")

	kDate := hmacSHA256([]byte("AWS4"+cfg.SecretKey), dateStamp)
	kRegion := hmacSHA256(kDate, region)
	kService := hmacSHA256(kRegion, "s3")
	kSigning := hmacSHA256(kService, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(kSigning, stringToSign))

	authHeader := fmt.Sprintf(
		"AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		cfg.AccessKey, credentialScope, signedHeaders, signature,
	)
	req.Header.Set("Authorization", authHeader)
}

func sha256Hex(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func hmacSHA256(key []byte, data string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(data))
	return mac.Sum(nil)
}

func encodeURIPath(p string) string {
	parts := strings.Split(p, "/")
	for i, part := range parts {
		parts[i] = encodeURIComponent(part)
	}
	return strings.Join(parts, "/")
}

func encodeURIComponent(s string) string {
	escaped := url.PathEscape(s)
	return strings.ReplaceAll(escaped, "+", "%20")
}
