package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/middleware"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

func TestPublishingModesAndTeam(t *testing.T) {
	setupSite(t)
	if err := models.SetSetting("developer_profiles", "[]"); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		"INSERT INTO admins(username,password,role) VALUES ('admin','x','super')",
		"INSERT INTO users(username,email,password) VALUES ('writer','writer@example.org','x')",
	} {
		if _, err := database.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	h := middleware.Use(buildMux())
	do := func(path, ct string, body io.Reader) string {
		t.Helper()
		method := "GET"
		if body != nil {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, body)
		key, role := "clv_user", util.SessionRoleUser
		if strings.HasPrefix(path, "/admin/") {
			key, role = "clv_admin", util.SessionRoleAdmin
		}
		r.AddCookie(&http.Cookie{Name: key, Value: util.SignSessionRoleVersion(1, role, 0, time.Hour)})
		token := strings.Repeat("b", 32)
		r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: token})
		r.Header.Set("Content-Type", ct)
		if !strings.HasPrefix(path, "/admin/") {
			r.Header.Set("X-CSRF-Token", token)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 200 && w.Code != 303 {
			t.Fatalf("%s %d %.160s", path, w.Code, w.Body.String())
		}
		if w.Code == 303 {
			return w.Header().Get("Location")
		}
		return w.Body.String()
	}
	get := func(path string) string { return do(path, "", nil) }
	raw := "  **hello**\n<script>demo</script>  "
	b, _ := json.Marshal(map[string]string{"content": raw})
	post := func() { do("/api/v1/posts", "application/json", bytes.NewReader(b)) }
	post()
	p := models.DefaultPrefs()
	p.MarkdownEditor = 1
	if err := models.SavePrefs(1, p); err != nil {
		t.Fatal(err)
	}
	post()
	var saved string
	if err := database.DB.QueryRow("SELECT content FROM posts WHERE id=1").Scan(&saved); err != nil || saved != raw {
		t.Fatalf("raw %q %v", saved, err)
	}
	if strings.Contains(get("/post/1/edit"), "data-md-editor") {
		t.Fatal("plain post converted when editing")
	}
	do("/post/1/edit", "application/x-www-form-urlencoded", strings.NewReader(url.Values{"content": {raw}}.Encode()))
	if html := get("/post/1"); !strings.Contains(html, "  **hello**\n&lt;script&gt;demo&lt;/script&gt;  ") || strings.Contains(html, "<strong>hello</strong>") {
		t.Fatal("plain post changed")
	}
	if !strings.Contains(get("/post/2"), "<strong>hello</strong>") {
		t.Fatal("markdown missing")
	}
	for _, path := range []string{"/api/v1/posts", "/search?q=hello", "/user"} {
		s := get(path)
		if !strings.Contains(s, "**hello**") {
			t.Error(path)
		}
		if path == "/api/v1/posts" && (!strings.Contains(s, `"isMarkdown":true`) || !strings.Contains(s, `"isMarkdown":false`)) {
			t.Error("missing flags")
		}
	}
	if strings.Contains(get("/post/1"), "markdown.css") {
		t.Error("plain post loaded markdown")
	}
	if !strings.Contains(get("/compose"), `name="isMarkdown" value="true"`) {
		t.Error("compose snapshot")
	}
	publish := func(text string, md bool) {
		data, _ := json.Marshal(map[string]any{"content": text, "isMarkdown": md})
		do("/api/v1/posts", "application/json", bytes.NewReader(data))
	}
	publish("**plain**\r\n<x>\x00\x01\t", false)
	if err := database.DB.QueryRow("SELECT content FROM posts WHERE id=3 AND is_markdown=0").Scan(&saved); err != nil || saved != "**plain**\n<x>\t" {
		t.Fatalf("plain normalization: %q %v", saved, err)
	}
	p.MarkdownEditor = 0
	if err := models.SavePrefs(1, p); err != nil {
		t.Fatal(err)
	}
	publish("**formatted**", true)
	for _, path := range []string{"/feed.xml", "/post/4/poster.svg", "/post/4"} {
		html := get(path)
		if !strings.Contains(html, "formatted") || strings.Contains(html, "**formatted**") {
			t.Errorf("markdown preview %s", path)
		}
	}
	if !strings.Contains(get("/feed.xml"), "**plain**") {
		t.Error("plain RSS")
	}
	for _, mode := range []string{"true", "false"} {
		do("/post/3/edit", "application/x-www-form-urlencoded", strings.NewReader(url.Values{"content": {"**plain**"}, "isMarkdown": {mode}}.Encode()))
		if strings.Contains(get("/post/3"), "<strong>plain</strong>") != (mode == "true") {
			t.Error("edit format", mode)
		}
	}
	if _, err := database.DB.Exec("INSERT INTO favorites(user_id,post_id,created_at) VALUES(1,4,?)", models.Now()); err != nil {
		t.Fatal(err)
	}
	if html := get("/user"); !strings.Contains(html, `id="favorites"`) || strings.Contains(html, `href="/favorites"`) || !strings.Contains(html, "<p>formatted</p>") {
		t.Error("inline favorites")
	}
	// Simulate an imported nullable column. All read paths must retain the row.
	for _, q := range []string{"ALTER TABLE posts RENAME COLUMN is_markdown TO saved_format", "ALTER TABLE posts ADD COLUMN is_markdown INTEGER", "UPDATE posts SET is_markdown=saved_format WHERE id<>3"} {
		if _, err := database.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{"/post/3", "/api/v1/posts", "/api/v1/posts/3", "/user", "/search?q=plain", "/feed.xml"} {
		if !strings.Contains(get(path), "**plain**") {
			t.Errorf("null format missing from %s", path)
		}
	}
	revision := func() string {
		s := get("/admin/settings")
		m := regexp.MustCompile(`name="revision" value="([a-f0-9]+)"`).FindStringSubmatch(s)
		if m == nil {
			t.Fatal("no revision")
		}
		return m[1]
	}
	change := func(action, index, name string, avatar bool) {
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		for k, v := range map[string]string{"_csrf": strings.Repeat("b", 32), "action": action, "index": index, "name": name, "note": "Hello", "website": "https://example.org", "revision": revision()} {
			form.WriteField(k, v)
		}
		if avatar {
			file, _ := form.CreateFormFile("avatar", "avatar.png")
			png.Encode(file, image.NewRGBA(image.Rect(0, 0, 64, 64)))
		}
		form.Close()
		if loc := do("/admin/settings/developers", form.FormDataContentType(), &buf); !strings.Contains(loc, "team_saved=1") {
			t.Fatal(loc)
		}
	}
	change("add", "", "First", true)
	change("add", "", "Second", false)
	change("edit", "0", "Renamed", false)
	change("up", "1", "", false)
	html := get("/about")
	if !strings.Contains(html, "/uploads/avatars/") || !strings.Contains(html, "Renamed") || strings.Index(html, "Second") > strings.Index(html, "Renamed") {
		t.Fatal("team update")
	}
	change("delete", "0", "", false)
	if strings.Contains(get("/about"), "Second") {
		t.Fatal("delete")
	}
}

func TestExistingPostFormats(t *testing.T) {
	setupSite(t)
	for _, stmt := range []string{"INSERT INTO posts(nickname,content) VALUES('author','**sample**')", "ALTER TABLE posts DROP COLUMN is_markdown"} {
		if _, err := database.DB.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	if models.QueryInt("SELECT is_markdown FROM posts WHERE id=1") != 1 {
		t.Fatal("legacy Markdown lost")
	}
	if _, err := database.DB.Exec("UPDATE posts SET is_markdown=0"); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	if models.QueryInt("SELECT is_markdown FROM posts WHERE id=1") != 0 {
		t.Fatal("explicit plain post changed")
	}
}
