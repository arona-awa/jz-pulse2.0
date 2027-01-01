package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"clearlove/internal/ai"
	"clearlove/internal/database"
	"clearlove/internal/middleware"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

func TestManualAIReview(t *testing.T) {
	setupSite(t)
	srv := middleware.Use(buildMux())
	_, err := database.DB.Exec(`INSERT INTO admins(username,password,role,perms) VALUES ('root','x','super','[]'),('reports','x','custom','["reports"]')`)
	if err != nil {
		t.Fatal(err)
	}
	request := func(path string, uid int64, body string, want int) string {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		csrf := strings.Repeat("a", 32)
		r.Header.Set("X-CSRF-Token", csrf)
		r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: csrf})
		r.AddCookie(&http.Cookie{Name: "clv_admin", Value: util.SignSessionRoleVersion(uid, util.SessionRoleAdmin, 0, time.Hour)})
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s status %d, want %d", path, w.Code, want)
		}
		return w.Body.String()
	}
	for _, path := range []string{"/admin/reports/review", "/admin/ai/moderation"} {
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, httptest.NewRequest("POST", path, nil))
		if w.Code != 403 {
			t.Fatalf("missing CSRF check: %s", path)
		}
	}
	if !ai.QueueReview("帖子巡查", 8, "测试帖子", "疑似广告", "192.0.2.7", "sample") || !ai.QueueReview("发帖预审", 0, "另一次提交", "待复核", "192.0.2.8", "different") {
		t.Fatal("queue failed")
	}
	page := request("/admin/reports", 1, "", 200)
	if !strings.Contains(page, "测试帖子") || !strings.Contains(page, "确认永久封禁") {
		t.Fatal("missing review")
	}
	const path = "/admin/reports/review"
	const body = "id=1&decision=both&confirm=1&ip=192.0.2.3"
	request(path, 2, body, 403)
	request(path, 1, "id=1&decision=ip", 400)
	if models.QueryInt("SELECT COUNT(*) FROM bans") != 0 {
		t.Fatal("ban before approval")
	}
	request(path, 1, body, 303)
	request(path, 1, body, 409)
	request(path, 1, "id=2&decision=dismiss", 303)
	if models.QueryInt("SELECT COUNT(*) FROM bans") != 2 || models.QueryInt("SELECT COUNT(*) FROM bans WHERE bvalue IN ('192.0.2.7','sample')") != 2 || models.QueryInt("SELECT COUNT(*) FROM ai_ban_reviews") != 0 || models.QueryInt("SELECT COUNT(*) FROM audit_logs WHERE action='ai_review'") != 2 {
		t.Fatal("unexpected targets or audit history")
	}

	if err := models.SetSettingGroup(map[string]string{"ai_base": "https://example.org", "ai_key": "stored-secret", "ai_model": "reviewer", "ai_precheck": "1", "ai_enabled": "0", "polish_config": "independent"}); err != nil {
		t.Fatal(err)
	}
	defer models.SetSettingGroup(map[string]string{"ai_base": "", "ai_key": "", "ai_model": "", "ai_precheck": "", "ai_enabled": "", "polish_config": ""})
	page = request("/admin/ai", 1, "", 200)
	if strings.Contains(page, "stored-secret") || strings.Contains(page, "ai_auto_ban") || !strings.Contains(page, "ai_precheck") || !strings.Contains(page, "polish-settings") {
		t.Fatal("bad AI settings")
	}
	if strings.Contains(request("/admin/settings", 1, "", 200), "ai_precheck") {
		t.Fatal("old form still present")
	}
	request("/admin/settings", 1, "site_name=wall&ai_key=wrong&ai_model=wrong", 303)
	if models.GetSetting("ai_precheck") != "1" || models.GetSetting("ai_model") != "reviewer" {
		t.Fatal("site settings affected AI")
	}
	vals := url.Values{"ai_base": {"https://example.org"}, "ai_model": {"new-model"}, "ai_vision": {"1"}}
	request("/admin/ai/moderation", 1, vals.Encode(), 303)
	if models.GetSetting("ai_key") != "stored-secret" || models.GetSetting("ai_model") != "new-model" || models.GetSetting("polish_config") != "independent" {
		t.Fatal("AI settings not isolated")
	}
	vals.Set("ai_base", "https://other.example")
	request("/admin/ai/moderation", 1, vals.Encode(), 303)
	if models.GetSetting("ai_base") != "https://example.org" {
		t.Fatal("provider changed without key")
	}
}

func TestPrecheckRejectsWithoutBan(t *testing.T) {
	setupSite(t)
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": `{"violation":true,"reason":"测试原因"}`}}}})
	}))
	defer mock.Close()
	for k, v := range map[string]string{"ai_enabled": "1", "ai_precheck": "1", "ai_base": mock.URL, "ai_key": "test", "ai_model": "reviewer"} {
		if err := models.SetSetting(k, v); err != nil {
			t.Fatal(err)
		}
		defer models.SetSetting(k, "")
	}
	if _, err := database.DB.Exec("INSERT INTO posts(content,status) VALUES('test',1)"); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/v1/comments", strings.NewReader("post_id=1&content=test"))
	csrf := strings.Repeat("a", 32)
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("X-CSRF-Token", csrf)
	r.AddCookie(&http.Cookie{Name: "clv_csrf", Value: csrf})
	w := httptest.NewRecorder()
	middleware.Use(buildMux()).ServeHTTP(w, r)
	if w.Code != 400 || !strings.Contains(w.Body.String(), "测试原因") || models.QueryInt("SELECT COUNT(*) FROM comments") != 0 || models.QueryInt("SELECT COUNT(*) FROM bans") != 0 || models.QueryInt("SELECT COUNT(*) FROM ai_ban_reviews WHERE source='评论预审' AND content='test'") != 1 {
		t.Fatalf("precheck failed: %d %s", w.Code, w.Body.String())
	}
}
