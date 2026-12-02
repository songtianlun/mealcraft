package mailer

import (
	"bytes"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

// Message represents an outbound MIME email with plain text and HTML alternatives.
type Message struct {
	To      []string
	Subject string
	Text    string
	HTML    string
}

// Sender sends an email using the provided SMTP configuration.
type Sender func(cfg model.SMTPConfig, msg Message) error

// IsConfigured returns true if cfg has enough fields to connect and send mail.
func IsConfigured(cfg model.SMTPConfig) bool {
	return strings.TrimSpace(cfg.Host) != "" && cfg.Port > 0 && effectiveFromEmail(cfg) != ""
}

// IsReady returns true if SMTP is enabled and minimally configured.
func IsReady(cfg model.SMTPConfig) bool {
	return cfg.Enabled && IsConfigured(cfg)
}

func effectiveFromEmail(cfg model.SMTPConfig) string {
	if strings.TrimSpace(cfg.FromEmail) != "" {
		return strings.TrimSpace(cfg.FromEmail)
	}
	if strings.Contains(cfg.Username, "@") {
		return strings.TrimSpace(cfg.Username)
	}
	return ""
}

// ParseEmails parses a list of raw email strings (including comma/semicolon-separated strings),
// validates each address, deduplicates case-insensitively, and enforces maxCount.
func ParseEmails(rawList []string, maxCount int) ([]string, error) {
	seen := make(map[string]bool)
	out := make([]string, 0, len(rawList))

	for _, raw := range rawList {
		replaced := strings.NewReplacer("，", ",", "；", ",", ";", ",", "\n", ",", "\r", ",").Replace(raw)
		for _, part := range strings.Split(replaced, ",") {
			token := strings.TrimSpace(part)
			if token == "" {
				continue
			}
			addr, err := mail.ParseAddress(token)
			if err != nil || !strings.Contains(addr.Address, "@") {
				return nil, fmt.Errorf("邮箱格式不正确：%s", token)
			}
			// Guard against header injection.
			if strings.ContainsAny(addr.Address, "\r\n") {
				return nil, fmt.Errorf("邮箱格式不正确：%s", token)
			}
			lower := strings.ToLower(addr.Address)
			if seen[lower] {
				continue
			}
			seen[lower] = true
			out = append(out, addr.Address)
			if maxCount > 0 && len(out) > maxCount {
				return nil, fmt.Errorf("单次最多发送到 %d 个邮箱", maxCount)
			}
		}
	}
	if len(out) == 0 {
		return nil, errors.New("请填写至少一个有效的收件人邮箱")
	}
	return out, nil
}

// Send delivers a MIME multipart/alternative email over SMTP (SSL/TLS, STARTTLS, or plain).
func Send(cfg model.SMTPConfig, msg Message) error {
	host := strings.TrimSpace(cfg.Host)
	if host == "" {
		return errors.New("SMTP 服务器地址不能为空")
	}
	if cfg.Port <= 0 || cfg.Port > 65535 {
		return errors.New("SMTP 端口无效")
	}
	fromEmail := effectiveFromEmail(cfg)
	if fromEmail == "" {
		return errors.New("发件人邮箱不能为空")
	}
	if _, err := mail.ParseAddress(fromEmail); err != nil {
		return fmt.Errorf("发件人邮箱格式无效: %w", err)
	}
	if len(msg.To) == 0 {
		return errors.New("收件人不能为空")
	}

	fromName := strings.TrimSpace(cfg.FromName)
	if fromName == "" {
		fromName = "MealCraft"
	}

	rawMIME, err := buildMIMEMessage(fromName, fromEmail, msg)
	if err != nil {
		return err
	}

	addr := net.JoinHostPort(host, fmt.Sprintf("%d", cfg.Port))
	dialer := &net.Dialer{Timeout: 15 * time.Second}
	tlsConfig := &tls.Config{
		ServerName: host,
		MinVersion: tls.VersionTLS12,
	}

	var client *smtp.Client
	enc := strings.ToLower(strings.TrimSpace(cfg.Encryption))
	switch enc {
	case "ssl", "tls", "smtps":
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, tlsConfig)
		if err != nil {
			return fmt.Errorf("连接 SMTP (SSL/TLS) 失败: %w", err)
		}
		_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
		c, err := smtp.NewClient(conn, host)
		if err != nil {
			_ = conn.Close()
			return fmt.Errorf("初始化 SMTP 客户端失败: %w", err)
		}
		client = c
	default:
		conn, err := dialer.Dial("tcp", addr)
		if err != nil {
			return fmt.Errorf("连接 SMTP 服务器失败: %w", err)
		}
		_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
		c, err := smtp.NewClient(conn, host)
		if err != nil {
			_ = conn.Close()
			return fmt.Errorf("初始化 SMTP 客户端失败: %w", err)
		}
		if enc == "starttls" {
			ok, _ := c.Extension("STARTTLS")
			if !ok {
				_ = c.Close()
				return errors.New("SMTP 服务器不支持 STARTTLS，请尝试切换为 SSL/TLS (465) 或不加密")
			}
			if err := c.StartTLS(tlsConfig); err != nil {
				_ = c.Close()
				return fmt.Errorf("STARTTLS 握手失败: %w", err)
			}
		}
		client = c
	}
	defer client.Close()

	if strings.TrimSpace(cfg.Username) != "" {
		if ok, mechs := client.Extension("AUTH"); ok {
			if err := authenticateSMTP(client, mechs, cfg.Username, cfg.Password, host); err != nil {
				return fmt.Errorf("SMTP 身份验证失败: %w", err)
			}
		}
	}

	if err := client.Mail(fromEmail); err != nil {
		return fmt.Errorf("设置发件人失败: %w", err)
	}
	for _, rcpt := range msg.To {
		if err := client.Rcpt(rcpt); err != nil {
			return fmt.Errorf("设置收件人 %s 失败: %w", rcpt, err)
		}
	}
	wc, err := client.Data()
	if err != nil {
		return fmt.Errorf("发送邮件内容失败: %w", err)
	}
	if _, err := wc.Write(rawMIME); err != nil {
		_ = wc.Close()
		return fmt.Errorf("写入邮件数据失败: %w", err)
	}
	if err := wc.Close(); err != nil {
		return fmt.Errorf("提交邮件数据失败: %w", err)
	}
	_ = client.Quit()
	return nil
}

func authenticateSMTP(client *smtp.Client, mechs, username, password, host string) error {
	upper := strings.ToUpper(mechs)
	if strings.Contains(upper, "PLAIN") {
		if err := client.Auth(smtp.PlainAuth("", username, password, host)); err == nil {
			return nil
		} else if !strings.Contains(upper, "LOGIN") {
			return err
		}
	}
	if strings.Contains(upper, "LOGIN") {
		return client.Auth(&loginAuth{username: username, password: password})
	}
	return client.Auth(smtp.PlainAuth("", username, password, host))
}

// loginAuth implements SMTP AUTH LOGIN used by many providers (QQ, 163, Aliyun, Office365).
type loginAuth struct {
	username string
	password string
}

func (a *loginAuth) Start(_ *smtp.ServerInfo) (string, []byte, error) {
	return "LOGIN", []byte{}, nil
}

func (a *loginAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	prompt := strings.ToLower(strings.TrimSpace(string(fromServer)))
	if strings.Contains(prompt, "username") || strings.Contains(prompt, "user") {
		return []byte(a.username), nil
	}
	if strings.Contains(prompt, "password") || strings.Contains(prompt, "pass") {
		return []byte(a.password), nil
	}
	return nil, fmt.Errorf("unexpected LOGIN challenge: %q", string(fromServer))
}

func buildMIMEMessage(fromName, fromEmail string, msg Message) ([]byte, error) {
	var randBuf [12]byte
	_, _ = rand.Read(randBuf[:])
	boundary := "mc-" + hex.EncodeToString(randBuf[:])
	msgIDDomain := "mealcraft.local"
	if parts := strings.Split(fromEmail, "@"); len(parts) == 2 && parts[1] != "" {
		msgIDDomain = parts[1]
	}
	msgID := fmt.Sprintf("<%d.%s@%s>", time.Now().UnixNano(), hex.EncodeToString(randBuf[:6]), msgIDDomain)

	encodedFrom := fmt.Sprintf("%s <%s>", mime.QEncoding.Encode("utf-8", fromName), fromEmail)
	encodedSubject := mime.QEncoding.Encode("utf-8", strings.ReplaceAll(strings.ReplaceAll(msg.Subject, "\r", ""), "\n", ""))

	var buf bytes.Buffer
	buf.WriteString("From: " + encodedFrom + "\r\n")
	buf.WriteString("To: " + strings.Join(msg.To, ", ") + "\r\n")
	buf.WriteString("Subject: " + encodedSubject + "\r\n")
	buf.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	buf.WriteString("Message-ID: " + msgID + "\r\n")
	buf.WriteString("MIME-Version: 1.0\r\n")
	buf.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n")
	buf.WriteString("\r\n")

	// Plain text part
	buf.WriteString("--" + boundary + "\r\n")
	buf.WriteString("Content-Type: text/plain; charset=\"utf-8\"\r\n")
	buf.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
	buf.WriteString(wrapBase64([]byte(msg.Text)))
	buf.WriteString("\r\n")

	// HTML part
	buf.WriteString("--" + boundary + "\r\n")
	buf.WriteString("Content-Type: text/html; charset=\"utf-8\"\r\n")
	buf.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
	buf.WriteString(wrapBase64([]byte(msg.HTML)))
	buf.WriteString("\r\n")

	buf.WriteString("--" + boundary + "--\r\n")
	return buf.Bytes(), nil
}

func wrapBase64(data []byte) string {
	enc := base64.StdEncoding.EncodeToString(data)
	var out strings.Builder
	for i := 0; i < len(enc); i += 76 {
		end := i + 76
		if end > len(enc) {
			end = len(enc)
		}
		out.WriteString(enc[i:end])
		out.WriteString("\r\n")
	}
	return out.String()
}
