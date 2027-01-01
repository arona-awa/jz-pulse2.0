package ai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/models"
)

func TestPatrolNeverBans(t *testing.T) {
	old := config.Cfg
	config.Cfg.DBType = "sqlite"
	config.Cfg.SQLitePath = filepath.Join(t.TempDir(), "review.db")
	defer func() { config.Cfg = old }()
	if err := database.Connect(); err != nil {
		t.Fatal(err)
	}
	defer func() { database.DB.Close(); database.DB = nil }()
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"ai_auto_delete", "ai_auto_ban"} {
		if err := models.SetSetting(k, "1"); err != nil {
			t.Fatal(err)
		}
		defer models.SetSetting(k, "0")
	}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": `{"action":"delete","reason":"违规"}`}}}})
	}))
	defer mock.Close()
	c := &struct{ Base, Key, Model string }{mock.URL, "dummy", "reviewer"}
	for _, kind := range []string{"post", "comment"} {
		if _, err := database.DB.Exec("INSERT INTO " + kind + "s(content,ip,fingerprint) VALUES('示例','192.0.2.1','device')"); err != nil {
			t.Fatal(err)
		}
		if verdict := applyVerdict(c, patrolTask{Kind: kind, ID: 1, Content: "示例"}); verdict != "delete" {
			t.Fatal(verdict)
		}
	}
	if models.QueryInt("SELECT COUNT(*) FROM bans") != 0 || models.QueryInt("SELECT COUNT(*) FROM ai_ban_reviews") != 2 {
		t.Fatal("expected manual review only")
	}
}
