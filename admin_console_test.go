package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/middleware"
	"clearlove/internal/util"
)

func TestAdminConsoleLayoutAndControls(t *testing.T) {
	setupSite(t)
	for _, sql := range []string{
		"INSERT INTO admins(id,username,password,role,perms) VALUES (1,'root','x','super','')",
		"INSERT INTO admins(id,username,password,role,perms) VALUES (2,'mod','x','custom','[\"posts\"]')",
	} {
		if _, err := database.DB.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	h := middleware.Use(buildMux())
	get := func(path string, adminID int64) string {
		t.Helper()
		r := httptest.NewRequest("GET", path, nil)
		r.AddCookie(&http.Cookie{
			Name:  "clv_admin",
			Value: util.SignSessionRoleVersion(adminID, util.SessionRoleAdmin, 0, time.Hour),
		})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("%s as admin %d: %d %.180s", path, adminID, w.Code, w.Body.String())
		}
		return w.Body.String()
	}

	dash := get("/admin", 1)
	for _, want := range []string{
		`id="admin-nav-filter"`,
		`id="admin-theme-toggle"`,
		`id="admin-crumb-current"`,
		`id="admin-quick-jump"`,
		`data-group-label="内容运营"`,
		`data-group-label="风控审核"`,
		`data-group-label="站点配置"`,
		`data-group-label="扩展与接口"`,
		`data-group-label="运维与安全"`,
		`class="server-telemetry card"`,
		`v` + config.Version,
		`class="trend-bars"`,
		`class="quick-ops-grid"`,
		`onclick="openDonate()"`,
	} {
		if !strings.Contains(dash, want) {
			t.Errorf("/admin missing %q", want)
		}
	}

	settings := get("/admin/settings", 1)
	for _, want := range []string{
		`data-settings-tabs`,
		`data-setting-section="basic"`,
		`data-setting-section="auth"`,
		`data-setting-section="mail"`,
		`data-setting-section="advanced"`,
		`data-setting-section="team"`,
		`data-setting-section="themes"`,
		`id="admin-save-bar"`,
		`action="/admin/settings"`,
		`action="/admin/settings/developers"`,
		`action="/admin/theme/upload"`,
	} {
		if !strings.Contains(settings, want) {
			t.Errorf("/admin/settings missing %q", want)
		}
	}

	// 普通帖子审核员只看到有权限的分组，不显示站点配置与超管运维项
	modDash := get("/admin", 2)
	if !strings.Contains(modDash, `data-group-label="内容运营"`) {
		t.Error("moderator should see 内容运营 group")
	}
	for _, forbidden := range []string{`data-group-label="站点配置"`, `href="/admin/backup"`, `href="/admin/migrate"`} {
		if strings.Contains(modDash, forbidden) {
			t.Errorf("moderator should not see %q", forbidden)
		}
	}
}

func TestTopicPathEscape(t *testing.T) {
	setupSite(t)
	for _, sql := range []string{
		"INSERT INTO topics(id,name) VALUES (1,'#表白')",
		"INSERT INTO posts(id,user_id,nickname,content,topic_id,status) VALUES (1,0,'匿名','测试内容',1,1)",
	} {
		if _, err := database.DB.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	h := middleware.Use(buildMux())
	get := func(target string) string {
		t.Helper()
		r := httptest.NewRequest("GET", target, nil)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("GET %s: %d %.180s", target, w.Code, w.Body.String())
		}
		return w.Body.String()
	}

	const wantHref = `href="/topic/%23%E8%A1%A8%E7%99%BD"`
	for _, path := range []string{"/", "/post/1"} {
		body := get(path)
		if !strings.Contains(body, wantHref) {
			t.Errorf("%s missing encoded topic href %s", path, wantHref)
		}
		if strings.Contains(body, `href="/topic/#`) {
			t.Errorf("%s leaked raw # in topic href", path)
		}
	}

	topicPage := get("/topic/%23%E8%A1%A8%E7%99%BD")
	if !strings.Contains(topicPage, `id="masonry" data-topic="#表白"`) {
		t.Error("encoded topic page missing decoded data-topic=\"#表白\"")
	}
}

