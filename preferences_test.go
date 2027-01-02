package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/middleware"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

func TestReadingPreferences(t *testing.T) {
	setupSite(t)
	if _, err := database.DB.Exec("INSERT INTO users(username,email,password) VALUES ('首页','demo@example.org','x')"); err != nil {
		t.Fatal(err)
	}
	srv := middleware.Use(buildMux())
	request := func(path, lang string, user bool, body string) string {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: "clv_lang", Value: lang})
		if user {
			r.AddCookie(&http.Cookie{Name: "clv_user", Value: util.SignSessionRoleVersion(1, util.SessionRoleUser, 0, time.Hour)})
		}
		token := strings.Repeat("a", 32)
		r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: token})
		r.Header.Set("X-CSRF-Token", token)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		if w.Code != 200 || strings.Contains(w.Body.String(), "页面渲染失败") {
			t.Fatalf("%s %s: %d %.180s", path, lang, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	for l, labels := range map[string][]string{"en": {"Display language", "Card corners"}, "ja": {"表示言語", "カードの角"}, "es": {"Idioma de la interfaz", "Esquinas de tarjeta"}} {
		for _, path := range []string{"/", "/user", "/food", "/music", "/about", "/terms"} {
			s := request(path, l, false, "")
			if !strings.Contains(s, "<html lang=\""+l+"\"") || !strings.Contains(s, "/i18n/"+l+"?") || !strings.Contains(s, "</html>") {
				t.Errorf("%s %s: incomplete page", path, l)
			}
			if path == "/user" && !strings.Contains(s, labels[0]) {
				t.Errorf("guest %s missing picker", l)
			}
		}
		if !strings.Contains(request("/i18n/"+l, l, false, ""), labels[1]) {
			t.Error("missing dictionary", l)
		}
		request("/api/prefs", "zh", true, `{"lang":"`+l+`","appearance":{"radius":"round","font":"serif","shadow":"soft","density":"compact","leading":"loose","motion":"reduce"}}`)
		p := models.GetPrefs(1)
		if p.Lang != l || p.Appearance.Motion != "reduce" {
			t.Fatalf("missing prefs: %+v", p)
		}
		s := request("/user", "zh", true, "")
		for _, v := range []string{labels[1], "首页", `data-radius="round"`, `data-font="serif"`, `data-shadow="soft"`, `data-density="compact"`, `data-leading="loose"`, `data-motion="reduce"`} {
			if !strings.Contains(s, v) {
				t.Errorf("%s missing %s", l, v)
			}
		}
	}
	request("/api/prefs", "zh", true, `{"lang":"unsupported","appearance":{"radius":"bad"}}`)
	p := models.GetPrefs(1)
	if p.Lang != "zh" || p.Appearance.Radius != "default" || p.Appearance.Font != "serif" {
		t.Fatalf("invalid fallback: %+v", p)
	}
	if !strings.Contains(request("/terms?original=zh", "ja", false, ""), "用户协议") {
		t.Error("missing original")
	}
}

// Counts and covers must follow the same visibility rules as the profile feed.
func TestSpaceLayout(t *testing.T) {
	setupSite(t)
	for _, sql := range []string{
		"INSERT INTO users(username,email,password) VALUES ('author','author@example.org','x')",
		"INSERT INTO posts(user_id,nickname,content,status) VALUES (1,'author','public',1),(1,'匿名','anonymous',1),(1,'author','pending',0)",
		"INSERT INTO medias(post_id,path) VALUES (1,'/public.jpg'),(2,'/anonymous.jpg'),(3,'/pending.jpg')",
	} {
		if _, err := database.DB.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	h := middleware.Use(buildMux())
	get := func(path string, self bool) string {
		r := httptest.NewRequest("GET", path, nil)
		if self {
			r.AddCookie(&http.Cookie{Name: "clv_user", Value: util.SignSessionRoleVersion(1, util.SessionRoleUser, 0, time.Hour)})
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatal(path, w.Code)
		}
		return w.Body.String()
	}
	for path, parent := range map[string]string{
		"/": "", "/food": "", "/user": "", "/chat": "", "/music": "/user", "/post/1": "/", "/post/1/edit": "/post/1", "/compose": "/", "/messages": "/user", "/favorites": "/user", "/about": "/", "/search": "/",
	} {
		body := get(path, true)
		for _, key := range []string{"navigation.css", `class="pulse-nav"`, `class="pulse-plus"`, `class="pulse-mail"`, `id="mu-open"`} {
			if strings.Count(body, key) != 1 {
				t.Errorf("%s: missing or duplicate %s", path, key)
			}
		}
		if strings.Contains(body, `class="fab"`) {
			t.Errorf("%s: legacy button", path)
		}
		if (parent == "") != (!strings.Contains(body, `class="nav-return"`)) || (parent != "" && !strings.Contains(body, `class="nav-return" href="`+parent+`"`)) {
			t.Errorf("%s: wrong parent %q", path, parent)
		}
	}
	public := get("/u/1", false)
	if !strings.Contains(public, "/public.jpg") || !strings.Contains(public, "<b>1</b>动态") || strings.Contains(public, "/anonymous.jpg") || strings.Contains(public, "/pending.jpg") || strings.Contains(public, "id=\"settings\"") {
		t.Fatal("incorrect public space")
	}
	if err := models.SetSetting("developer_profiles", `[{"Name":"<B>","Avatar":"/static/team/one.jpg","Website":"https://example.org"}]`); err != nil {
		t.Fatal(err)
	}
	private := get("/user", true)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/manual", nil))
	if w.Code != 302 || w.Header().Get("Location") != "/user#settings/manual" {
		t.Error("old manual link")
	}
	for _, html := range []string{private, get("/user", false)} {
		if !strings.Contains(html, `id="manual-coin"`) || !strings.Contains(html, `href="#manual-coin"`) || strings.Count(html, `id="coin"`) != 1 {
			t.Error("manual anchors")
		}
	}
	for _, html := range []string{private, get("/about", false)} {
		if !strings.Contains(html, "<strong>&lt;B&gt;</strong>") || strings.Count(html, `class="team-avatar"`) != 1 || !strings.Contains(html, `href="https://example.org"`) {
			t.Error("missing escaped developer list")
		}
	}
	if strings.Contains(private, "avatar-quick") || strings.Contains(private, "href=\"#account-bind\"") || !strings.Contains(private, "id=\"avatar-pick\"") {
		t.Error("profile shortcuts")
	}
	for _, key := range []string{"manual", "binding", "about", "account", "security", "school", "language", "theme", "columns", "font", "appearance", "editor", "notifications", "background"} {
		links := 1
		if key == "manual" {
			links = 2
		}
		if strings.Count(private, "data-pane=\""+key+"\"") != 1 || strings.Count(private, "href=\"#settings/"+key+"\"") != links {
			t.Errorf("settings panel %s", key)
		}
	}
	if !strings.Contains(private, "<b>3</b>动态") {
		t.Error("own count")
	}
	home := get("/", false)
	for _, key := range []string{"story-strip", "space.css", "pulse-plus", "20276791.html"} {
		if !strings.Contains(home, key) {
			t.Error(key)
		}
	}
	if strings.Contains(home, "sections.css") {
		t.Error("home should not load sections.css")
	}
	if _, err := database.DB.Exec("INSERT INTO food_places(user_id,shop_name,location,description,tag,status,created_at) VALUES (1,'测试面馆','北门','好吃','正餐',1,'2027-01-02T00:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	foodPage := get("/food", true)
	for _, key := range []string{"sections.css", "pulse-section", `id="food-filter-bar"`, `data-food-tag="正餐"`, `data-rank="1"`} {
		if !strings.Contains(foodPage, key) {
			t.Errorf("/food missing %s", key)
		}
	}
	foodDetail := get("/food/1", true)
	for _, key := range []string{"sections.css", "food-detail-grid", "food-score-panel"} {
		if !strings.Contains(foodDetail, key) {
			t.Errorf("/food/1 missing %s", key)
		}
	}
	chatPage := get("/chat", true)
	for _, key := range []string{"sections.css", "chat-shell", "chat-rail", "chat-send-label"} {
		if !strings.Contains(chatPage, key) {
			t.Errorf("/chat missing %s", key)
		}
	}
	aboutPage := get("/about", false)
	for _, key := range []string{"sections.css", "about-grid", "about-banner", "about-card card reveal"} {
		if !strings.Contains(aboutPage, key) {
			t.Errorf("/about missing %s", key)
		}
	}
	if _, err := database.DB.Exec("UPDATE posts SET is_markdown=1,content=? WHERE id=1", "## 小标题\n\n**加粗** 与 <script>alert(1)</script>"); err != nil {
		t.Fatal(err)
	}
	// 阅读者偏好不影响已标记 Markdown 的帖子
	if models.DefaultPrefs().MarkdownEditor != 0 {
		t.Fatalf("expected default MarkdownEditor=0, got %d", models.DefaultPrefs().MarkdownEditor)
	}
	if !strings.Contains(private, `id="pref-md-editor"`) || strings.Contains(private, `id="pref-md-editor" checked`) {
		t.Error("settings missing markdown editor toggle default off")
	}
	detailPage := get("/post/1", true)
	for _, key := range []string{"markdown.css", "detail-content md-body", "<h3>小标题</h3>", "<strong>加粗</strong>", "&lt;script&gt;alert(1)&lt;/script&gt;"} {
		if !strings.Contains(detailPage, key) {
			t.Errorf("/post/1 missing %s", key)
		}
	}
	if strings.Contains(detailPage, "<script>alert(1)</script>") {
		t.Error("/post/1 leaked raw script tag")
	}
	for _, path := range []string{"/compose", "/post/1/edit"} {
		ep := get(path, true)
		for _, forbidden := range []string{"markdown.css", "Markdown源码视图", "md-toolbar", "data-md-rich"} {
			if strings.Contains(ep, forbidden) {
				t.Errorf("%s should not include %s when markdown_editor is off", path, forbidden)
			}
		}
	}
	// 默认每行帖子数应关闭（0 = 自适应），且顶栏只保留空间入口
	if models.DefaultPrefs().Columns != 0 {
		t.Fatalf("expected default Columns=0, got %d", models.DefaultPrefs().Columns)
	}
	if !strings.Contains(home, `>空间</a>`) || strings.Contains(home, "pulse-nav-settings") || strings.Contains(home, "pulse-settings") {
		t.Error("unexpected space navigation")
	}
	if !strings.Contains(private, `data-clv-cols="0"`) || !strings.Contains(private, `id="pref-cols-custom"`) {
		t.Error("settings missing optional columns toggle default off")
	}
	// 已有列数配置的老用户保存其它设置后，原列数应保留
	if _, err := database.DB.Exec("INSERT INTO user_prefs(user_id,theme,cols,font_scale,updated_at) VALUES(1,'dark',2,100,'2027-01-02T00:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	if p := models.GetPrefs(1); p.Columns != 2 || p.MarkdownEditor != 0 {
		t.Fatalf("existing user saved cols=2 and default markdown_editor=0 should be preserved, got %+v", p)
	}
	savedUserPage := get("/user", true)
	if !strings.Contains(savedUserPage, `data-clv-cols="2"`) || !strings.Contains(savedUserPage, `id="pref-cols-custom" checked`) {
		t.Error("existing user custom columns preference not reflected as checked")
	}
	// 在个人设置中开启 Markdown 编辑器后，发帖/编辑页展示工具栏与源码切换，同时原有 cols=2 保持不变
	token := strings.Repeat("b", 32)
	req := httptest.NewRequest("POST", "/api/prefs", strings.NewReader(`{"markdown_editor":1}`))
	req.AddCookie(&http.Cookie{Name: "clv_user", Value: util.SignSessionRoleVersion(1, util.SessionRoleUser, 0, time.Hour)})
	req.AddCookie(&http.Cookie{Name: "clv_csrf", Value: token})
	req.Header.Set("X-CSRF-Token", token)
	req.Header.Set("Content-Type", "application/json")
	rw := httptest.NewRecorder()
	h.ServeHTTP(rw, req)
	if rw.Code != 200 {
		t.Fatalf("POST /api/prefs markdown_editor=1 failed: %d %s", rw.Code, rw.Body.String())
	}
	if p := models.GetPrefs(1); p.MarkdownEditor != 1 || p.Columns != 2 {
		t.Fatalf("expected markdown_editor=1 and cols=2 preserved, got %+v", p)
	}
	for _, path := range []string{"/compose", "/post/1/edit"} {
		ep := get(path, true)
		for _, key := range []string{"markdown.css", "Markdown源码视图", "md-toolbar", "data-md-rich", `data-md-cmd="bold"`} {
			if !strings.Contains(ep, key) {
				t.Errorf("%s missing %s when markdown_editor is enabled", path, key)
			}
		}
	}
}
