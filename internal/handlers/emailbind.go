// 个人主页邮箱绑定：发送验证码（AJAX）与提交验证码完成绑定/更换邮箱。
// OAuth 注册用户初始只有占位邮箱（email_verified=0），必须经过邮箱验证码验证
// 才能在个人主页绑定真实邮箱；验证成功后 email_verified=1，才允许绑定 QQ/微信。
package handlers

import (
	"fmt"
	"net/http"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/mailer"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

// validateBindEmail 校验并归一化待绑定邮箱。
// 返回 (email, 错误消息)；错误消息为空串表示通过。
func validateBindEmail(u *models.User, raw string) (string, string) {
	email := strings.TrimSpace(raw)
	if email == "" {
		return "", "请输入邮箱"
	}
	if len(email) > 128 {
		return "", "邮箱长度超出限制"
	}
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		return "", "邮箱格式不正确"
	}
	if models.IsOAuthPlaceholderEmail(email) {
		return "", "不能绑定占位邮箱"
	}
	if u == nil {
		return "", "请先登录"
	}
	// 已登录用户绑定邮箱：明确提示被其他账号占用，避免把当前账号的邮箱改到别人名下的冲突。
	if models.QueryInt("SELECT COUNT(1) FROM users WHERE LOWER(email)=LOWER(?) AND id<>?", email, u.ID) > 0 {
		return "", "该邮箱已被其他账号使用"
	}
	return email, ""
}

// ProfileEmailCode POST /profile/email/code（JSON，AJAX；CSRF 由中间件校验）
func ProfileEmailCode(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	host := strings.TrimSpace(models.GetSetting("smtp_host"))
	if host == "" {
		fail(w, http.StatusBadRequest, "站点未配置邮件服务，暂不能绑定邮箱")
		return
	}
	rawEmail := strings.TrimSpace(r.FormValue("email"))
	ip := util.ClientIP(r)
	if !util.RateAllow("bindemail-ip:"+ip, 10, 10*time.Minute) ||
		!util.RateAllow("bindemail-user:"+strconv.FormatInt(u.ID, 10), 5, 10*time.Minute) ||
		!util.RateAllow("bindemail-mail:"+strings.ToLower(rawEmail), 3, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "发送过于频繁，请稍后再试")
		return
	}
	email, msg := validateBindEmail(u, rawEmail)
	if msg != "" {
		fail(w, http.StatusBadRequest, msg)
		return
	}
	code := fmt.Sprintf("%06d", randomInt(1000000))
	// 同邮箱旧验证码作废，避免多条并存增加爆破面。
	_, _ = database.DB.Exec("DELETE FROM verifications WHERE email=?", email)
	if _, err := database.DB.Exec(
		"INSERT INTO verifications(email,code,expires) VALUES(?,?,?)",
		email, code, time.Now().UTC().Add(10*time.Minute).Format(time.RFC3339)); err != nil {
		fail(w, http.StatusInternalServerError, "验证码生成失败")
		return
	}
	if err := mailer.SendCode(host, models.GetSetting("smtp_port"),
		models.GetSetting("smtp_user"), models.GetSetting("smtp_pass"),
		models.GetSetting("smtp_from"), email, code); err != nil {
		util.Log("error", "绑定邮箱验证码邮件发送失败: %v", err)
		fail(w, http.StatusInternalServerError, "验证码发送失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"msg": "验证码已发送，请查收邮箱"})
}

// ProfileEmailSave POST /profile/email（表单，CSRF 由中间件校验）
// 已通过验证的用户也可更换邮箱（同样必须验证码）。
func ProfileEmailSave(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	uidStr := strconv.FormatInt(u.ID, 10)
	back := func(msg string) {
		http.Redirect(w, r, "/u/"+uidStr+"?err="+url.QueryEscape(msg)+"#account-bind", http.StatusSeeOther)
	}
	if strings.TrimSpace(models.GetSetting("smtp_host")) == "" {
		back("站点未配置邮件服务，暂不能绑定邮箱")
		return
	}
	if !util.RateAllow("bindemail-verify:"+uidStr, 20, 10*time.Minute) {
		back("操作过于频繁，请稍后再试")
		return
	}
	email, msg := validateBindEmail(u, r.FormValue("email"))
	if msg != "" {
		back(msg)
		return
	}
	code := strings.TrimSpace(r.FormValue("code"))
	if code == "" {
		back("请输入邮箱验证码")
		return
	}
	key := "vcode:" + email
	var vid int64
	var dbCode, exp string
	err := database.DB.QueryRow(
		"SELECT id,code,expires FROM verifications WHERE email=? ORDER BY id DESC LIMIT 1", email).
		Scan(&vid, &dbCode, &exp)
	if err != nil || !codeValid(exp) {
		back("邮箱验证码错误或已过期")
		return
	}
	if dbCode != code {
		// 与注册验证码相同的防爆破策略：同一邮箱连续错误 5 次即作废当前验证码。
		if codeTryBlocked(key) {
			_, _ = database.DB.Exec("DELETE FROM verifications WHERE id=?", vid)
			codeTryReset(key)
			back("验证码错误次数过多，请重新获取验证码")
			return
		}
		codeTryFail(key)
		back("邮箱验证码错误或已过期")
		return
	}
	codeTryReset(key)
	if _, err := database.DB.Exec("UPDATE users SET email=?, email_verified=1 WHERE id=?", email, u.ID); err != nil {
		if models.QueryInt("SELECT COUNT(1) FROM users WHERE LOWER(email)=LOWER(?) AND id<>?", email, u.ID) > 0 {
			back("该邮箱已被其他账号使用")
			return
		}
		util.Log("error", "绑定邮箱失败 uid=%d: %v", u.ID, err)
		back("保存失败，请稍后再试")
		return
	}
	_, _ = database.DB.Exec("DELETE FROM verifications WHERE email=?", email)
	http.Redirect(w, r, "/u/"+uidStr+"?ok=email#account-bind", http.StatusSeeOther)
}
