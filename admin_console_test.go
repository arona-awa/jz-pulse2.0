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
		`id="admin-side-resizer"`,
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
	if strings.Index(dash, `class="quick-ops-grid"`) > strings.Index(dash, `class="trend-bars"`) {
		t.Error("quick-ops-grid should appear above trend-bars on dashboard")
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

func TestAdminReportHandleIdempotent(t *testing.T) {
	setupSite(t)
	for _, sql := range []string{
		"INSERT INTO admins(id,username,password,role,perms) VALUES (1,'root','x','super','')",
		"INSERT INTO posts(id,user_id,nickname,content,status) VALUES (10,0,'匿名','待审帖子',1)",
		"INSERT INTO reports(id,post_id,reason,status,created_at) VALUES (1,10,'测试举报',0,'2027-01-02T00:00:00Z')",
	} {
		if _, err := database.DB.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	h := middleware.Use(buildMux())
	csrf := strings.Repeat("c", 32)
	postHandle := func(action string) int {
		r := httptest.NewRequest("POST", "/admin/reports/handle", strings.NewReader("_csrf="+csrf+"&id=1&action="+action))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(1, util.SessionRoleAdmin, 0, time.Hour)})
		r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: csrf})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}

	if code := postHandle("keep"); code != http.StatusSeeOther {
		t.Fatalf("first handle expected 303, got %d", code)
	}
	// 第二次重复提交（即使改传 hide）应幂等忽略，既不隐藏帖子也不重复写 ai_logs
	if code := postHandle("hide"); code != http.StatusSeeOther {
		t.Fatalf("second handle expected 303, got %d", code)
	}
	var logCount, postStatus int
	if err := database.DB.QueryRow("SELECT COUNT(1) FROM ai_logs WHERE post_id=10").Scan(&logCount); err != nil || logCount != 1 {
		t.Fatalf("expected exactly 1 ai_logs row, got %d (err=%v)", logCount, err)
	}
	if err := database.DB.QueryRow("SELECT status FROM posts WHERE id=10").Scan(&postStatus); err != nil || postStatus != 1 {
		t.Fatalf("expected post status to remain 1, got %d (err=%v)", postStatus, err)
	}

	r := httptest.NewRequest("GET", "/admin/reports", nil)
	r.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(1, util.SessionRoleAdmin, 0, time.Hour)})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatalf("GET /admin/reports: %d", w.Code)
	}
	body := w.Body.String()
	if strings.Contains(body, `action="/admin/reports/handle"`) {
		t.Error("handled report should not render handle form buttons")
	}
	if !strings.Contains(body, "暂无待处理举报") || !strings.Contains(body, "已处理举报记录") {
		t.Error("expected pending empty state and handled reports archive")
	}
}

func TestAdminMetricsAPIAndVisuals(t *testing.T) {
	setupSite(t)
	if _, err := database.DB.Exec("INSERT INTO admins(id,username,password,role,perms) VALUES (1,'root','x','super','')"); err != nil {
		t.Fatal(err)
	}
	h := middleware.Use(buildMux())

	// 未登录访问必须被拦截（401）
	rUnauth := httptest.NewRequest("GET", "/admin/api/metrics", nil)
	wUnauth := httptest.NewRecorder()
	h.ServeHTTP(wUnauth, rUnauth)
	if wUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated /admin/api/metrics, got %d", wUnauth.Code)
	}

	// 管理员登录访问应返回 JSON 指标与历史数组
	r := httptest.NewRequest("GET", "/admin/api/metrics", nil)
	r.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(1, util.SessionRoleAdmin, 0, time.Hour)})
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /admin/api/metrics: %d %.180s", w.Code, w.Body.String())
	}
	body := w.Body.String()
	for _, want := range []string{`"ok":true`, `"cpu_percent"`, `"mem_percent"`, `"disk_percent"`, `"cpu_history"`, `"mem_history"`, `"cpu_cores"`} {
		if !strings.Contains(body, want) {
			t.Errorf("/admin/api/metrics missing %s", want)
		}
	}

	// 仪表盘应渲染环形仪表、实时走势 SVG 与 7 日柱状图
	rDash := httptest.NewRequest("GET", "/admin", nil)
	rDash.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(1, util.SessionRoleAdmin, 0, time.Hour)})
	wDash := httptest.NewRecorder()
	h.ServeHTTP(wDash, rDash)
	if wDash.Code != http.StatusOK {
		t.Fatalf("GET /admin: %d", wDash.Code)
	}
	dash := wDash.Body.String()
	for _, want := range []string{`id="server-metrics-panel"`, `id="m-cpu-ring"`, `id="m-mem-ring"`, `id="m-disk-ring"`, `id="m-history-svg"`, `class="trend-vchart"`} {
		if !strings.Contains(dash, want) {
			t.Errorf("/admin missing %s", want)
		}
	}
}



