package handler

import (
	"bytes"
	"io"
	"net/http"
	"strings"

	"github.com/songtianlun/mealcraft/internal/model"
	"github.com/songtianlun/mealcraft/internal/s3client"
	"github.com/songtianlun/mealcraft/internal/store"
)

const maxImageUploadBytes = 10 << 20 // 10 MiB

func (s *Server) handleUploadStatus(w http.ResponseWriter, _ *http.Request) {
	cfg, err := s.store.GetS3Config()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取附件上传状态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": s3client.IsReady(cfg),
	})
}

func (s *Server) handleAdminGetS3(w http.ResponseWriter, _ *http.Request) {
	cfg, err := s.store.GetS3Config()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "获取 S3 配置失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"s3": store.S3View(cfg),
	})
}

func (s *Server) handleAdminUpdateS3(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled        bool   `json:"enabled"`
		Endpoint       string `json:"endpoint"`
		Region         string `json:"region"`
		Bucket         string `json:"bucket"`
		AccessKey      string `json:"access_key"`
		SecretKey      string `json:"secret_key"`
		ClearSecretKey bool   `json:"clear_secret_key"`
		KeyPrefix      string `json:"key_prefix"`
		CDNURL         string `json:"cdn_url"`
		PathStyle      *bool  `json:"path_style"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式错误")
		return
	}

	existing, err := s.store.GetS3Config()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 S3 配置失败")
		return
	}

	pathStyle := existing.PathStyle
	if req.PathStyle != nil {
		pathStyle = *req.PathStyle
	}

	effectiveSecret := req.SecretKey
	if effectiveSecret == "" && !req.ClearSecretKey {
		effectiveSecret = existing.SecretKey
	}

	if req.Enabled {
		if strings.TrimSpace(req.Endpoint) == "" {
			writeError(w, http.StatusBadRequest, "开启附件上传时必须填写 S3 Endpoint")
			return
		}
		if strings.TrimSpace(req.Bucket) == "" {
			writeError(w, http.StatusBadRequest, "开启附件上传时必须填写 Bucket 名称")
			return
		}
		if strings.TrimSpace(req.AccessKey) == "" || effectiveSecret == "" {
			writeError(w, http.StatusBadRequest, "开启附件上传时必须填写 Access Key 和 Secret Key")
			return
		}
	}

	saved, err := s.store.UpdateS3Config(model.S3Config{
		Enabled:   req.Enabled,
		Endpoint:  req.Endpoint,
		Region:    req.Region,
		Bucket:    req.Bucket,
		AccessKey: req.AccessKey,
		SecretKey: req.SecretKey,
		KeyPrefix: req.KeyPrefix,
		CDNURL:    req.CDNURL,
		PathStyle: pathStyle,
	}, req.ClearSecretKey)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "保存 S3 配置失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"s3": store.S3View(saved),
	})
}

func (s *Server) handleAdminTestS3(w http.ResponseWriter, r *http.Request) {
	var req struct {
		S3 *model.S3Config `json:"s3,omitempty"`
	}
	_ = decodeJSON(r, &req)

	savedCfg, err := s.store.GetS3Config()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 S3 配置失败")
		return
	}

	effectiveCfg := savedCfg
	if req.S3 != nil && strings.TrimSpace(req.S3.Endpoint) != "" {
		effectiveCfg = *req.S3
		if effectiveCfg.SecretKey == "" {
			effectiveCfg.SecretKey = savedCfg.SecretKey
		}
		if strings.TrimSpace(effectiveCfg.Region) == "" {
			effectiveCfg.Region = "auto"
		}
	}

	if !s3client.IsConfigured(effectiveCfg) {
		writeError(w, http.StatusBadRequest, "请先填写完整的 Endpoint、Bucket、AccessKey 和 SecretKey")
		return
	}

	if err := s.testS3(r.Context(), effectiveCfg); err != nil {
		writeError(w, http.StatusBadRequest, "S3 连接测试失败："+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleUploadImage(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.resolveSpace(w, r, true); !ok {
		return
	}

	cfg, err := s.store.GetS3Config()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取 S3 配置失败")
		return
	}
	if !s3client.IsReady(cfg) {
		writeError(w, http.StatusBadRequest, "管理员尚未在系统管理中开启 S3 附件上传支持")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxImageUploadBytes+512*1024)
	if err := r.ParseMultipartForm(maxImageUploadBytes); err != nil {
		writeError(w, http.StatusBadRequest, "上传图片超过 10MB 限制或表单格式错误")
		return
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "请选择要上传的图片文件")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxImageUploadBytes+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, "读取图片失败")
		return
	}
	if len(data) == 0 {
		writeError(w, http.StatusBadRequest, "图片文件不能为空")
		return
	}
	if len(data) > maxImageUploadBytes {
		writeError(w, http.StatusBadRequest, "单张图片不能超过 10MB")
		return
	}

	contentType, ext, ok := detectAllowedImage(data)
	if !ok {
		writeError(w, http.StatusBadRequest, "仅支持 JPG、PNG、WebP、GIF 格式的图片")
		return
	}

	scope := strings.TrimSpace(r.FormValue("scope"))
	key := s3client.BuildObjectKey(cfg, scope, ext)

	res, err := s.uploadS3(r.Context(), cfg, key, contentType, data)
	if err != nil {
		writeError(w, http.StatusBadGateway, "图片上传失败："+err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, res)
}

func detectAllowedImage(data []byte) (contentType string, ext string, ok bool) {
	ct := http.DetectContentType(data)
	switch ct {
	case "image/jpeg":
		return "image/jpeg", "jpg", true
	case "image/png":
		return "image/png", "png", true
	case "image/gif":
		return "image/gif", "gif", true
	case "image/webp":
		return "image/webp", "webp", true
	}
	// Fallback RIFF/WEBP check in case DetectContentType returns application/octet-stream.
	if len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")) {
		return "image/webp", "webp", true
	}
	return "", "", false
}
