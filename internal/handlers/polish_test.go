package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

func createPolishUser(t *testing.T, name string) (int64, string) {
	t.Helper()
	res, err := database.DB.Exec(
		"INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES(?,?,?,1,1,?)",
		name, name+"@example.com", "x", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, err := res.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	return uid, util.SignSessionRoleVersion(uid, util.SessionRoleUser, 0, time.Hour)
}

func TestPolishConfigAndPreview(t *testing.T) {
	setupOAuthTest(t)
	for k, v := range map[string]string{"ai_key": "moderation-only", "polish_config": "", "require_login_post": "1"} {
		if err := models.SetSetting(k, v); err != nil {
			t.Fatal(err)
		}
		defer models.SetSetting(k, "")
	}
	res, err := database.DB.Exec("INSERT INTO admins(username,password,role,created_at) VALUES ('polisher','x','super',?)", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res.LastInsertId()
	admin := util.SignSessionRoleVersion(id, util.SessionRoleAdmin, 0, time.Hour)
	_, user := createPolishUser(t, "polisher")
	var reply atomic.Value
	reply.Store(`{"choices":[{"message":{"content":"今天真好。"},"finish_reason":"stop"}]}`)
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer polish-only" {
			t.Error("wrong endpoint or key")
		}
		var data struct {
			Model    string
			Messages []struct{ Content string }
		}
		if json.NewDecoder(r.Body).Decode(&data) != nil || len(data.Messages) != 2 || data.Model != "editor" {
			t.Error("bad payload")
		}
		w.Write([]byte(reply.Load().(string)))
	}))
	defer upstream.Close()
	old := polishClient
	polishClient = upstream.Client()
	defer func() { polishClient = old }()
	form := url.Values{"base": {upstream.URL + "/v1/"}, "key": {"polish-only"}, "model": {"editor"}, "enabled": {"1"}}
	run := func(fn http.HandlerFunc, body, sess string, want int) string {
		t.Helper()
		r := httptest.NewRequest("POST", "/", strings.NewReader(body))
		if sess == admin {
			r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
			r.AddCookie(&http.Cookie{Name: "clv_admin", Value: sess})
		} else if sess != "" {
			r.AddCookie(&http.Cookie{Name: "clv_user", Value: sess})
		}
		w := httptest.NewRecorder()
		fn(w, r)
		if w.Code != want || strings.Contains(w.Body.String(), "polish-only") {
			t.Fatalf("status=%d want=%d", w.Code, want)
		}
		return w.Body.String()
	}
	run(AdminPolishSave, form.Encode(), "", 302)
	run(AdminPolishTest, form.Encode(), admin, 200)
	if loadPolish().Enabled {
		t.Fatal("test changed settings")
	}
	run(AdminPolishSave, form.Encode(), admin, 200)
	form.Del("key")
	run(AdminPolishTest, form.Encode(), admin, 200)
	form.Set("base", "https://other.example")
	run(AdminPolishTest, form.Encode(), admin, 400)
	run(AdminPolishSave, form.Encode(), admin, 400)
	if models.GetSetting("ai_key") != "moderation-only" || loadPolish().Key != "polish-only" {
		t.Fatal("settings mixed")
	}
	const body = `{"text":"今天天气不错"}`
	run(ComposePolish, body, "", 401)
	run(ComposePolish, `{"text":" "}`, user, 400)
	run(ComposePolish, `{"text":"`+strings.Repeat("文", 3001)+`"}`, user, 400)
	if !strings.Contains(run(ComposePolish, body, user, 200), "今天真好。") {
		t.Fatal("missing preview")
	}
	reply.Store(`{"choices":[{"message":{"content":"partial"},"finish_reason":"length"}]}`)
	run(ComposePolish, body, user, 502)
	form.Del("enabled")
	form.Set("clear", "1")
	run(AdminPolishSave, form.Encode(), admin, 200)
	if loadPolish().Key != "" {
		t.Fatal("clear failed")
	}
	run(ComposePolish, body, user, 503)
}
