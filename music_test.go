package main

import (
	"bytes"
	"clearlove/internal/database"
	"clearlove/internal/middleware"
	"clearlove/internal/util"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMusic(t *testing.T) {
	dir := setupSite(t)
	srv := middleware.Use(buildMux())
	for _, q := range []string{
		"INSERT INTO admins(username,password,role) VALUES ('admin','x','super')",
		"INSERT INTO users(username,email,password) VALUES ('user','a@a.org','x'),('other','b@a.org','x')",
	} {
		if _, err := database.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	do := func(method, path string, id int64, body io.Reader, ct string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, body)
		if id < 0 {
			r.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(1, util.SessionRoleAdmin, 0, time.Hour)})
		}
		if id > 0 {
			r.AddCookie(&http.Cookie{Name: "clv_user", Value: util.SignSessionRoleVersion(id, util.SessionRoleUser, 0, time.Hour)})
		}
		token := strings.Repeat("a", 32)
		r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: token})
		r.Header.Set("X-CSRF-Token", token)
		r.Header.Set("Content-Type", ct)
		if strings.HasPrefix(path, "/music/audio/") {
			r.Header.Set("Range", "bytes=2-4")
		}
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		return w
	}
	get := func(path string, id int64) string { return do("GET", path, id, nil, "").Body.String() }
	if !strings.Contains(get("/music", 0), "mu-player") || !strings.Contains(get("/admin/music", -1), "mu-upload") {
		t.Fatal("music page")
	}
	if do("POST", "/admin/music", 1, nil, "").Code != 302 {
		t.Fatal("upload permission")
	}
	if do("POST", "/music/playlist/1/add", 0, nil, "").Code != 401 {
		t.Fatal("guest save")
	}
	if err := os.MkdirAll(filepath.Join(dir, "music"), 0750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "music", "dummy.opus"), []byte("abcdefgh"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec("INSERT INTO music_tracks(title,artist,seconds,filename) VALUES('test','artist',30,'dummy.opus')"); err != nil {
		t.Fatal(err)
	}
	w := do("GET", "/music/audio/1", 0, nil, "")
	if w.Code != 206 || w.Body.String() != "cde" || w.Header().Get("Content-Range") != "bytes 2-4/8" {
		t.Fatalf("range %d %v", w.Code, w.Header())
	}
	for _, path := range []string{"/", "/food", "/about", "/music", "/manual", "/user", "/privacy", "/register"} {
		for _, uid := range []int64{0, 1} {
			html := get(path, uid)
			link := `href="/user" aria-label="用户"`
			if strings.Count(html, `id="mu-open"`) != 1 || strings.Count(html, `id="mu-seek"`) != 1 || !strings.Contains(html, link) {
				t.Fatalf("mini player %s user %d", path, uid)
			}
		}
	}
	for _, uid := range []int64{0, 1} {
		html := get("/user?next=/messages", uid)
		for _, part := range []string{`class="hub-grid"`, `class="hub-main"`, `class="hub-side"`, `href="/manual"`, `id="level"`, `id="coin"`, "每天最多计入 25 经验", "硬币与投币", "私信"} {
			if !strings.Contains(html, part) {
				t.Fatalf("missing user tool %s uid %d", part, uid)
			}
		}
		for _, part := range []string{`id="prefs-page"`, `id="account-bind"`, `id="avatar-input"`, `action="/profile/password"`, `id="card-edit"`} {
			if (strings.Count(html, part) == 1) != (uid > 0) {
				t.Fatalf("incorrect account controls %s uid %d", part, uid)
			}
		}
		_, hub, _ := strings.Cut(html, `<nav class="hub-links"`)
		tools, _, _ := strings.Cut(hub, "</nav>")
		if strings.Contains(tools, `href="/messages"`) != (uid > 0) {
			t.Fatal("user hub message link")
		}
		if strings.Contains(html, `name="next" value="/messages"`) != (uid == 0) {
			t.Fatal("login return path")
		}
	}
	if strings.Contains(get("/u/2", 1), `id="prefs-page"`) {
		t.Fatal("other profile settings")
	}
	for _, action := range []string{"add", "add", "remove"} {
		w := do("POST", "/music/playlist/1/"+action, 1, nil, "")
		if w.Code != 200 {
			t.Fatalf("playlist %d %s", w.Code, w.Body.String())
		}
		queue := get("/music/queue", 1)
		if !strings.Contains(queue, `"Title":"test"`) || strings.Contains(queue, "dummy.opus") || strings.Contains(queue, `"Saved":true`) != (action == "add") || strings.Contains(get("/music/queue", 2), `"Saved":true`) {
			t.Fatal("queue metadata or isolation")
		}
		const saved = `data-saved="true"`
		if strings.Contains(get("/music", 1), saved) != (action == "add") || strings.Contains(get("/music", 2), saved) {
			t.Fatal("playlist isolation")
		}
	}
	t.Run("RejectMP3", func(t *testing.T) {
		for _, filename := range []string{"bad.mp3", "bad.opus"} {
			var body bytes.Buffer
			m := multipart.NewWriter(&body)
			file, err := m.CreateFormFile("track", filename)
			if err != nil {
				t.Fatal(err)
			}
			file.Write([]byte("ID3"))
			m.Close()
			w := do("POST", "/admin/music", -1, &body, m.FormDataContentType())
			if filename == "bad.opus" && w.Code == 503 {
				t.Skip("no ffprobe")
			}
			if w.Code != 400 {
				t.Fatalf("%s: %d", filename, w.Code)
			}
		}
	})
	t.Run("DirectOpus", func(t *testing.T) {
		if _, err := exec.LookPath("ffmpeg"); err != nil {
			t.Skip("no ffmpeg")
		}
		input, err := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anullsrc", "-t", "2", "-c:a", "libopus", "-f", "opus", "pipe:1").Output()
		if err != nil {
			t.Fatal(err)
		}
		var body bytes.Buffer
		m := multipart.NewWriter(&body)
		file, err := m.CreateFormFile("track", "silence.opus")
		if err != nil {
			t.Fatal(err)
		}
		file.Write(input)
		m.Close()
		w := do("POST", "/admin/music", -1, &body, m.FormDataContentType())
		if w.Code != 200 {
			t.Fatalf("upload %d %s", w.Code, w.Body.String())
		}
		var name string
		if err := database.DB.QueryRow("SELECT filename FROM music_tracks WHERE title='silence'").Scan(&name); err != nil {
			t.Fatal(err)
		}
		b, err := os.ReadFile(filepath.Join(dir, "music", name))
		if err != nil || !bytes.Equal(b, input) {
			t.Fatal("expected unchanged Opus bytes")
		}
	})
}
