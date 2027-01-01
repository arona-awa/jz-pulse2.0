package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/handlers"
	"clearlove/internal/models"
)

func TestAccountJourney(t *testing.T) {
	setupSite(t)
	for k, v := range map[string]string{"allow_register": "1", "smtp_host": "smtp.invalid"} {
		if err := models.SetSetting(k, v); err != nil {
			t.Fatal(err)
		}
	}
	form := url.Values{"username": {"测试同学"}, "email": {"student@example.invalid"}, "password": {"sample-local-4321"}, "next": {"/compose?from=wall"}, "code": {"123456"}}
	post := func(path string, handler http.HandlerFunc) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", path, strings.NewReader(form.Encode()))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		handler(w, r)
		if !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatal("expected no-store")
		}
		return w
	}
	retry := func(w *httptest.ResponseRecorder, expected ...string) {
		t.Helper()
		html := w.Body.String()
		for _, v := range expected {
			if !strings.Contains(html, v) {
				t.Fatalf("missing %s, status %d", v, w.Code)
			}
		}
		if strings.Contains(html, form.Get("password")) || strings.Contains(html, "value=\"123456\"") {
			t.Fatal("unexpected secret in response")
		}
	}
	success := func(w *httptest.ResponseRecorder) {
		t.Helper()
		if w.Code != 303 || w.Header().Get("Location") != form.Get("next") {
			t.Fatalf("redirect %d %q", w.Code, w.Header().Get("Location"))
		}
		for _, c := range w.Result().Cookies() {
			if c.Name == "clv_user" && c.HttpOnly && c.Value != "" {
				return
			}
		}
		t.Fatal("missing session")
	}
	retry(post("/register", handlers.RegisterSubmit), "邮箱验证码错误", form.Get("username"), form.Get("email"), form.Get("next"))
	_, err := database.DB.Exec("INSERT INTO verifications(email,code,expires) VALUES(?,?,?)", form.Get("email"), form.Get("code"), time.Now().Add(time.Minute).UTC().Format(time.RFC3339))
	if err != nil {
		t.Fatal(err)
	}
	success(post("/register", handlers.RegisterSubmit))
	if models.QueryInt("SELECT COUNT(*) FROM verifications WHERE email=?", form.Get("email")) != 0 {
		t.Fatal("code not consumed")
	}
	form.Del("code")
	form.Del("email")
	form.Set("password", "incorrect-local")
	retry(post("/login", handlers.LoginSubmit), "用户名或密码错误", form.Get("username"), form.Get("next"))
	form.Set("password", "sample-local-4321")
	success(post("/login", handlers.LoginSubmit))
}
