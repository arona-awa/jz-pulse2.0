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
		for _, path := range []string{"/", "/user", "/food", "/music", "/about", "/manual", "/terms"} {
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
