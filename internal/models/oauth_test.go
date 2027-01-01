package models

import (
	"path/filepath"
	"strings"
	"testing"

	"clearlove/internal/config"
	"clearlove/internal/database"
)

func TestOAuthPlaceholderEmail(t *testing.T) {
	e1 := OAuthPlaceholderEmail("qq", "1234567890")
	e2 := OAuthPlaceholderEmail("qq", "1234567890")
	e3 := OAuthPlaceholderEmail("wx", "1234567890")
	e4 := OAuthPlaceholderEmail("qq", "other")
	if e1 != e2 {
		t.Fatalf("占位邮箱应确定性生成: %q != %q", e1, e2)
	}
	if e1 == e3 || e1 == e4 {
		t.Fatalf("不同 provider/uid 不应生成相同占位邮箱")
	}
	if !strings.HasPrefix(e1, "oauth-qq-") || !strings.HasSuffix(e1, "@oauth.local") {
		t.Fatalf("占位邮箱格式错误: %q", e1)
	}
	if len(e1) > 128 {
		t.Fatalf("占位邮箱过长: %d", len(e1))
	}
	// provider 含非法字符时也必须生成安全格式
	weird := OAuthPlaceholderEmail("QQ/<script>", "uid")
	if strings.ContainsAny(weird, "/<>") || !IsOAuthPlaceholderEmail(weird) || len(weird) > 128 {
		t.Fatalf("非法 provider 未清洗: %q", weird)
	}
	if !IsOAuthPlaceholderEmail(e1) || !IsOAuthPlaceholderEmail("  Someone@OAuth.Local ") {
		t.Fatal("应识别占位邮箱（忽略大小写/空白）")
	}
	for _, real := range []string{"", "a@b.com", "x@oauth.local.evil.com", "x@notoauth.local", "oauth.local"} {
		if IsOAuthPlaceholderEmail(real) {
			t.Fatalf("不应把 %q 识别为占位邮箱", real)
		}
	}
}

func TestOAuthIdentityStore(t *testing.T) {
	root := t.TempDir()
	config.Cfg = config.Config{
		DataDir: root, UploadDir: filepath.Join(root, "uploads"),
		DBType: "sqlite", SQLitePath: filepath.Join(root, "oauth.db"),
		Installed: true, Secret: "oauth-test-secret",
	}
	if err := database.Connect(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if database.DB != nil {
			_ = database.DB.Close()
			database.DB = nil
		}
	})
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	res, err := database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('a','a@example.com','x',1,?)", Now())
	if err != nil {
		t.Fatal(err)
	}
	u1, _ := res.LastInsertId()
	res, _ = database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('b','b@example.com','x',1,?)", Now())
	u2, _ := res.LastInsertId()

	if _, err := database.DB.Exec("INSERT INTO oauth_identities(user_id,provider,social_uid,created_at) VALUES(?, 'qq','uid-1',?)", u2, Now()); err != nil {
		t.Fatal(err)
	}
	if GetUserOAuthIdentity(u2, "qq") != nil || GetUserOAuthProviders(u2)["qq"] {
		t.Fatal("旧平台绑定不应出现在素颜账号中")
	}
	if GetOAuthIdentity("qq", "uid-1") != nil {
		t.Fatal("未绑定时应返回 nil")
	}
	if err := CreateOAuthIdentity(u1, "qq", "uid-1", "昵称", "https://example.com/a.png"); err != nil {
		t.Fatal(err)
	}
	it := GetOAuthIdentity("qq", "uid-1")
	if it == nil || it.UserID != u1 || it.Nickname != "昵称" {
		t.Fatalf("GetOAuthIdentity = %+v", it)
	}
	if mine := GetUserOAuthIdentity(u1, "qq"); mine == nil || mine.SocialUID != "uid-1" {
		t.Fatalf("GetUserOAuthIdentity = %+v", mine)
	}
	if GetUserOAuthIdentity(u1, "wx") != nil {
		t.Fatal("未绑定的 provider 应返回 nil")
	}
	providers := GetUserOAuthProviders(u1)
	if !providers["qq"] || providers["wx"] {
		t.Fatalf("providers = %v", providers)
	}
	if len(GetUserOAuthProviders(u2)) != 0 {
		t.Fatal("u2 不应有任何绑定")
	}
	// 唯一约束：(provider, social_uid) 与 (user_id, provider)
	if err := CreateOAuthIdentity(u2, "qq", "uid-1", "", ""); err == nil {
		t.Fatal("同一第三方账号不应能绑定到第二个用户")
	}
	if err := CreateOAuthIdentity(u1, "qq", "uid-2", "", ""); err == nil {
		t.Fatal("同一用户同一 provider 不应重复绑定")
	}
	if err := CreateOAuthIdentity(u1, "wx", "uid-2", "", ""); err != nil {
		t.Fatalf("同一用户不同 provider 应允许: %v", err)
	}
}

func TestEmailVerifiedMigrationBackfillOnce(t *testing.T) {
	root := t.TempDir()
	config.Cfg = config.Config{
		DataDir: root, UploadDir: filepath.Join(root, "uploads"),
		DBType: "sqlite", SQLitePath: filepath.Join(root, "legacy.db"),
		Installed: true, Secret: "oauth-test-secret",
	}
	if err := database.Connect(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if database.DB != nil {
			_ = database.DB.Close()
			database.DB = nil
		}
	})
	// 模拟旧库：users 表尚无 email_verified 列。
	if _, err := database.DB.Exec(`CREATE TABLE users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username VARCHAR(64) NOT NULL UNIQUE, email VARCHAR(128) NOT NULL UNIQUE,
		password VARCHAR(128) NOT NULL, status INTEGER DEFAULT 1, created_at VARCHAR(40))`); err != nil {
		t.Fatal(err)
	}
	_, _ = database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('old','old@example.com','x',1,?)", Now())
	_, _ = database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('ph','oauth-qq-abc@oauth.local','x',1,?)", Now())

	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	if got := QueryInt("SELECT IFNULL(email_verified,0) FROM users WHERE username='old'"); got != 1 {
		t.Fatalf("历史真实邮箱账号应回填为已验证，实际 %d", got)
	}
	if got := QueryInt("SELECT IFNULL(email_verified,0) FROM users WHERE username='ph'"); got != 0 {
		t.Fatalf("占位邮箱账号不应被回填为已验证，实际 %d", got)
	}
	// 模拟后续（无 SMTP）注册的未验证账号：再次迁移不得回填。
	_, _ = database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('new','new@example.com','x',1,?)", Now())
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	if got := QueryInt("SELECT IFNULL(email_verified,0) FROM users WHERE username='new'"); got != 0 {
		t.Fatalf("重复启动迁移不应再次回填，实际 %d", got)
	}
	// 新库直接建表也应包含该列与 oauth_identities 表。
	var ddl string
	if err := database.DB.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name='oauth_identities'").Scan(&ddl); err != nil || !strings.Contains(ddl, "social_uid") {
		t.Fatalf("oauth_identities 表未创建: %v %q", err, ddl)
	}
}
