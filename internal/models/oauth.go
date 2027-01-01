package models

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"strings"

	"clearlove/internal/database"
)

// OAuthPlaceholderDomain 占位邮箱域名。OAuth 注册且未绑定真实邮箱的账号
// 使用该域名下的占位邮箱，绑定真实邮箱前 email_verified 恒为 0。
const OAuthPlaceholderDomain = "oauth.local"

// OAuthIdentity 第三方账号绑定关系。不保存 access_token。
type OAuthIdentity struct {
	ID        int64
	UserID    int64
	Provider  string
	SocialUID string
	Nickname  string
	Avatar    string
	CreatedAt string
}

// normalizeOAuthProvider 归一化 provider 为安全的小写字母数字串，用于生成占位邮箱。
func normalizeOAuthProvider(provider string) string {
	p := strings.ToLower(strings.TrimSpace(provider))
	var b strings.Builder
	for _, r := range p {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			if b.Len() < 12 {
				b.WriteRune(r)
			}
		}
	}
	if b.Len() == 0 {
		return "oauth"
	}
	return b.String()
}

// OAuthPlaceholderEmail 根据 provider 与 social_uid 生成确定性的占位邮箱。
// 形如 oauth-<provider>-<sha256 前 32 位>@oauth.local，长度远小于 128。
func OAuthPlaceholderEmail(provider, socialUID string) string {
	p := normalizeOAuthProvider(provider)
	sum := sha256.Sum256([]byte(SuyanProvider(p) + "\x00" + socialUID))
	return "oauth-" + p + "-" + hex.EncodeToString(sum[:])[:32] + "@" + OAuthPlaceholderDomain
}

// IsOAuthPlaceholderEmail 判断邮箱是否为系统生成的 OAuth 占位邮箱。
func IsOAuthPlaceholderEmail(email string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(email)), "@"+OAuthPlaceholderDomain)
}

// SuyanProvider 隔离不同聚合服务的身份空间。旧绑定保留，不参与新服务的登录。
func SuyanProvider(provider string) string { return "suyan:" + provider }

// GetOAuthIdentity 按 (provider, social_uid) 查询绑定关系，不存在返回 nil。
func GetOAuthIdentity(provider, socialUID string) *OAuthIdentity {
	if database.DB == nil || provider == "" || socialUID == "" {
		return nil
	}
	it := &OAuthIdentity{}
	err := database.DB.QueryRow(
		"SELECT id,user_id,provider,social_uid,IFNULL(nickname,''),IFNULL(avatar,''),IFNULL(created_at,'') FROM oauth_identities WHERE provider=? AND social_uid=?",
		SuyanProvider(provider), socialUID,
	).Scan(&it.ID, &it.UserID, &it.Provider, &it.SocialUID, &it.Nickname, &it.Avatar, &it.CreatedAt)
	if err != nil {
		return nil
	}
	it.Provider = provider
	return it
}

// GetUserOAuthIdentity 查询某用户已绑定的某个 provider，未绑定返回 nil。
func GetUserOAuthIdentity(userID int64, provider string) *OAuthIdentity {
	if database.DB == nil || userID <= 0 || provider == "" {
		return nil
	}
	it := &OAuthIdentity{}
	err := database.DB.QueryRow(
		"SELECT id,user_id,provider,social_uid,IFNULL(nickname,''),IFNULL(avatar,''),IFNULL(created_at,'') FROM oauth_identities WHERE user_id=? AND provider=?",
		userID, SuyanProvider(provider),
	).Scan(&it.ID, &it.UserID, &it.Provider, &it.SocialUID, &it.Nickname, &it.Avatar, &it.CreatedAt)
	if err != nil {
		return nil
	}
	it.Provider = provider
	return it
}

// GetUserOAuthProviders 返回用户已绑定的 provider 集合。
func GetUserOAuthProviders(userID int64) map[string]bool {
	out := map[string]bool{}
	if database.DB == nil || userID <= 0 {
		return out
	}
	rows, err := database.DB.Query("SELECT provider FROM oauth_identities WHERE user_id=?", userID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		if rows.Scan(&p) == nil && strings.HasPrefix(p, "suyan:") {
			out[strings.TrimPrefix(p, "suyan:")] = true
		}
	}
	return out
}

// CreateOAuthIdentity 写入绑定关系。唯一约束冲突由调用方处理/回查。
func CreateOAuthIdentity(userID int64, provider, socialUID, nickname, avatar string) error {
	if database.DB == nil || userID <= 0 || provider == "" || socialUID == "" {
		return sql.ErrNoRows
	}
	_, err := database.DB.Exec(
		"INSERT INTO oauth_identities(user_id,provider,social_uid,nickname,avatar,created_at) VALUES(?,?,?,?,?,?)",
		userID, SuyanProvider(provider), socialUID, nickname, avatar, Now())
	return err
}
