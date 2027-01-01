package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"clearlove/internal/ai"
	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

var moderationChecks = []string{"ai_enabled", "ai_autopatrol", "ai_precheck", "ai_vision", "ai_auto_delete"}

func moderationSettings() map[string]string {
	s := map[string]string{}
	for _, k := range append([]string{"ai_base", "ai_model", "ai_precheck_fail"}, moderationChecks...) {
		s[k] = models.GetSetting(k)
	}
	return s
}

var moderationSaveMu sync.Mutex

func AdminModerationSave(w http.ResponseWriter, r *http.Request) {
	if requireAdmin(w, r, models.PermSetting) == nil {
		return
	}
	reject := func(msg string) {
		http.Redirect(w, r, "/admin/ai?err="+url.QueryEscape(msg)+"#ai", http.StatusSeeOther)
	}
	if r.ParseForm() != nil || !r.PostForm.Has("ai_base") || !r.PostForm.Has("ai_model") {
		reject("请重新加载 AI 设置页")
		return
	}
	moderationSaveMu.Lock()
	defer moderationSaveMu.Unlock()
	old := moderationSettings()
	base := strings.TrimRight(strings.TrimSpace(r.PostForm.Get("ai_base")), "/")
	model := strings.TrimSpace(r.PostForm.Get("ai_model"))
	key := strings.TrimSpace(r.PostForm.Get("ai_key"))
	oldKey := models.GetSetting("ai_key")
	enabled := r.PostForm.Get("ai_enabled") == "1"
	if r.PostForm.Get("ai_key_clear") == "1" {
		if enabled || key != "" {
			reject("清除密钥前请停用审核并留空新密钥")
			return
		}
	} else if key == "" {
		if base != strings.TrimRight(old["ai_base"], "/") && oldKey != "" {
			reject("修改审核接口地址后请重新输入对应的密钥")
			return
		}
		key = oldKey
	}
	if base != "" && base != old["ai_base"] && (util.SecureRemoteURL(base) != nil || strings.ContainsAny(base, "?#")) {
		reject("请填写有效的 HTTPS 接口基础地址")
		return
	}
	settings := map[string]string{"ai_base": base, "ai_model": model, "ai_key": key, "ai_precheck_fail": "closed"}
	if r.PostForm.Get("ai_precheck_fail") == "open" {
		settings["ai_precheck_fail"] = "open"
	}
	changed := base != old["ai_base"] || key != oldKey || model != old["ai_model"]
	for _, k := range moderationChecks {
		settings[k] = "0"
		if r.PostForm.Get(k) == "1" {
			settings[k] = "1"
			if k != "ai_auto_delete" && old[k] != "1" {
				changed = true
			}
		}
	}
	if enabled && changed {
		if err := ai.ValidateConfig(base, key, model); err != nil {
			reject("审核连接检查失败，请核对接口地址、模型名和密钥。原设置已保留。")
			return
		}
	}
	if ai.SaveModerationSettings(settings) != nil {
		reject("审核设置保存失败")
		return
	}
	auditLog(r, "ai_settings", "", "更新审核与巡查设置")
	http.Redirect(w, r, "/admin/ai?saved=1#ai", http.StatusSeeOther)
}

type reviewRow struct {
	ID, SubjectID                    int64
	Source, Content, Reason, Created string
	HasIP, HasFP                     bool
}

type reviewPage struct {
	Rows        []reviewRow
	Count, Next int64
	Failed      bool
}

func pendingAIReviews(r *http.Request) reviewPage {
	var p reviewPage
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	p.Count = models.QueryInt("SELECT COUNT(*) FROM ai_ban_reviews")
	rows, err := database.DB.Query("SELECT id,subject_id,source,content,reason,created_at,ip!='',fingerprint!='' FROM ai_ban_reviews WHERE id>? ORDER BY id LIMIT 21", after)
	if err != nil {
		p.Failed = true
		return p
	}
	defer rows.Close()
	for rows.Next() {
		if len(p.Rows) == 20 {
			p.Next = p.Rows[19].ID
			break
		}
		var item reviewRow
		if rows.Scan(&item.ID, &item.SubjectID, &item.Source, &item.Content, &item.Reason, &item.Created, &item.HasIP, &item.HasFP) != nil {
			p.Failed = true
			break
		}
		p.Rows = append(p.Rows, item)
	}
	if rows.Err() != nil {
		p.Failed = true
	}
	return p
}

// AdminAIReview 只接受复核单 ID。封禁目标只能取自对应记录。
func AdminAIReview(w http.ResponseWriter, r *http.Request) {
	a := requireAdmin(w, r, models.PermReports)
	if a == nil {
		return
	}
	if !a.HasPerm(models.PermUsers) {
		http.Error(w, "需要封禁管理权限", 403)
		return
	}
	id, _ := strconv.ParseInt(r.PostFormValue("id"), 10, 64)
	choice := r.PostFormValue("decision")
	if id <= 0 || (choice != "dismiss" && (r.PostFormValue("confirm") != "1" || (choice != "ip" && choice != "fingerprint" && choice != "both"))) {
		http.Error(w, "请先核实内容并明确选择封禁范围", 400)
		return
	}
	err := decideAIReview(id, choice, a, util.ClientIP(r))
	switch {
	case errors.Is(err, sql.ErrNoRows):
		http.Error(w, "复核记录已处理或不存在，请刷新列表", 409)
	case err != nil:
		http.Error(w, "处理失败，未更改封禁记录，请刷新后重试", 500)
	default:
		http.Redirect(w, r, "/admin/reports#ai-review", http.StatusSeeOther)
	}
}

func decideAIReview(id int64, choice string, a *models.Admin, adminIP string) error {
	tx, err := database.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var ip, fp, source string
	var subject int64
	if err = tx.QueryRow("SELECT ip,fingerprint,source,subject_id FROM ai_ban_reviews WHERE id=?", id).Scan(&ip, &fp, &source, &subject); err != nil {
		return err
	}
	res, err := tx.Exec("DELETE FROM ai_ban_reviews WHERE id=?", id)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return sql.ErrNoRows
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for _, target := range []struct{ kind, value string }{{"ip", ip}, {"fingerprint", fp}} {
		if choice != target.kind && choice != "both" {
			continue
		}
		if target.value == "" {
			return errors.New("封禁目标不存在")
		}
		if _, err = tx.Exec("DELETE FROM bans WHERE btype=? AND bvalue=? AND expires_at<>'' AND expires_at<=?", target.kind, target.value, now); err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO bans(btype,bvalue,created_at) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM bans WHERE btype=? AND bvalue=?)", target.kind, target.value, now, target.kind, target.value); err != nil {
			return err
		}
	}
	detail := fmt.Sprintf("%s #%d，决定 %s", source, subject, choice)
	if _, err = tx.Exec("INSERT INTO audit_logs(admin_id,admin_name,action,target,detail,ip,created_at) VALUES(?,?,?,?,?,?,?)", a.ID, a.Username, "ai_review", int64ToStr(id), detail, adminIP, now); err != nil {
		return err
	}
	return tx.Commit()
}
