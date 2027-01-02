// 用户认证：登录、注册（可选邮箱验证码）、登出。
package handlers

import (
	"crypto/rand"
	"fmt"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"clearlove/internal/database"
	"clearlove/internal/mailer"
	"clearlove/internal/models"
	"clearlove/internal/plugin"
	"clearlove/internal/util"
)

// safeNextPath 只允许站内相对路径，阻断 //evil.com、/\evil.com 等开放重定向。
func safeNextPath(next string) string {
	next = strings.TrimSpace(next)
	if next == "" || !strings.HasPrefix(next, "/") ||
		strings.HasPrefix(next, "//") || strings.HasPrefix(next, "/\\") ||
		strings.ContainsAny(next, "\r\n\x00") {
		return "/"
	}
	u, err := url.Parse(next)
	if err != nil || u.Scheme != "" || u.Host != "" || u.User != nil {
		return "/"
	}
	return next
}

// Go 正则不支持 \u 转义，使用 \x{...} 表示中文区间
var usernameRe = regexp.MustCompile(`^[\w\x{4e00}-\x{9fa5}]{3,20}$`)

// loginDummyHash 用于账号不存在时的等时 bcrypt 比较（防止用户名枚举）。
var loginDummyHash = util.HashPassword("clv-dummy-password-" + util.RandomHex(8))

// ---------- 通用失败计数（防爆破/轰炸，进程内内存态） ----------

type tryEntry struct {
	Count int
	Until time.Time
}

var (
	codeTryMu     sync.Mutex
	codeTries     = map[string]tryEntry{}
	codeTriesSeen = time.Now()
)

// codeTryBlocked 是否被锁定（连续失败 5 次锁 10 分钟）
func codeTryBlocked(key string) bool {
	codeTryMu.Lock()
	defer codeTryMu.Unlock()
	t, ok := codeTries[key]
	if !ok {
		return false
	}
	if time.Now().After(t.Until) {
		delete(codeTries, key)
		return false
	}
	return t.Count >= 5
}

func codeTryFail(key string) {
	codeTryMu.Lock()
	defer codeTryMu.Unlock()
	// 定期整体回收过期条目，防止伪造 key 导致 map 无界增长
	if time.Since(codeTriesSeen) > time.Hour {
		codeTriesSeen = time.Now()
		now := time.Now()
		for k, v := range codeTries {
			if now.After(v.Until) {
				delete(codeTries, k)
			}
		}
	}
	t := codeTries[key]
	t.Count++
	t.Until = time.Now().Add(10 * time.Minute)
	codeTries[key] = t
}

func codeTryReset(key string) {
	codeTryMu.Lock()
	defer codeTryMu.Unlock()
	delete(codeTries, key)
}

// codeTryCount 当前失败次数（未锁定也返回计数，用于发码限流判断）
func codeTryCount(key string) int {
	codeTryMu.Lock()
	defer codeTryMu.Unlock()
	t, ok := codeTries[key]
	if !ok || time.Now().After(t.Until) {
		return 0
	}
	return t.Count
}

// LoginPage 登录页
func LoginPage(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if r.URL.Path == "/login" && CurrentUser(r) != nil {
		http.Redirect(w, r, "/user", http.StatusFound)
		return
	}
	next := safeNextPath(r.URL.Query().Get("next"))
	if r.URL.Query().Get("next") == "" {
		next = "/user"
	}
	Render(w, r, "layout.html", "pg_login", map[string]any{
		"err":          r.URL.Query().Get("err"),
		"next":         next,
		"oauthMethods": enabledOAuthMethods(),
	})
}

// LoginSubmit 登录校验，成功写入签名 Cookie（30天）
func LoginSubmit(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	ip := util.ClientIP(r)
	username := strings.TrimSpace(r.PostFormValue("username"))
	password := r.PostFormValue("password")
	fail := func(msg string) {
		Render(w, r, "layout.html", "pg_login", map[string]any{"err": msg, "formUsername": username, "next": safeNextPath(r.PostFormValue("next")), "oauthMethods": enabledOAuthMethods()})
	}
	// IP + 用户名双维度限流，防在线爆破。用户名维度加入 IP，避免任意访客
	// 用 10 次错误尝试把别人的账号全局锁死（账号锁定 DoS）。
	if !util.RateAllow("login-ip:"+ip, 20, 10*time.Minute) ||
		!util.RateAllow("login-user:"+strings.ToLower(username)+"|"+ip, 10, 10*time.Minute) {
		fail("尝试次数过多，请 10 分钟后再试")
		return
	}
	var id int64
	var hash string
	var status int
	var ver int64
	err := database.DB.QueryRow("SELECT id,password,status,IFNULL(session_version,0) FROM users WHERE username=?", username).
		Scan(&id, &hash, &status, &ver)
	if err != nil {
		// 账号不存在时也执行一次 bcrypt，避免响应时间泄露用户名是否存在。
		_ = util.CheckPassword(loginDummyHash, password)
		fail("用户名或密码错误")
		return
	}
	if !util.CheckPassword(hash, password) {
		fail("用户名或密码错误")
		return
	}
	if status != 1 {
		fail("账号已被禁用")
		return
	}
	// 应用型插件可拦截登录（filter.auth.login，如封禁名单、黑名单校验）
	if !plugin.ApplyFilterBool("filter.auth.login", true, map[string]any{"user_id": id, "username": username}) {
		fail("登录被站点插件拦截")
		return
	}
	models.AwardDailyLogin(id)
	setSessionCookie(w, r, "clv_user", id, util.SessionRoleUser, ver, 30*24*time.Hour)
	rotateCSRFCookie(w, r)
	plugin.Emit("user_login", map[string]any{"user_id": id, "username": username})
	http.Redirect(w, r, safeNextPath(r.PostFormValue("next")), http.StatusSeeOther)
}

// Logout 登出
func Logout(w http.ResponseWriter, r *http.Request) {
	clearSessionCookie(w, r, "clv_user")
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// RegisterPage 注册页
func RegisterPage(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	Render(w, r, "layout.html", "pg_register", map[string]any{
		"err":          r.URL.Query().Get("err"),
		"next":         safeNextPath(r.URL.Query().Get("next")),
		"allow":        models.GetSetting("allow_register") == "1",
		"needCode":     models.GetSetting("smtp_host") != "",
		"oauthMethods": enabledOAuthMethods(),
	})
}

// RegisterSubmit 注册。配置了 SMTP 时必须校验邮箱验证码
func RegisterSubmit(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	if models.GetSetting("allow_register") != "1" {
		http.Error(w, "站点已关闭注册", http.StatusForbidden)
		return
	}
	// 注册限流：同一 IP 每小时最多 5 个账号，避免脚本批量注册
	if !util.RateAllow("register:"+util.ClientIP(r), 5, time.Hour) {
		http.Error(w, "注册过于频繁，请稍后再试", http.StatusTooManyRequests)
		return
	}
	username := strings.TrimSpace(r.PostFormValue("username"))
	email := strings.TrimSpace(r.PostFormValue("email"))
	password := r.PostFormValue("password")
	code := strings.TrimSpace(r.PostFormValue("code"))
	q := func(msg string) {
		Render(w, r, "layout.html", "pg_register", map[string]any{
			"err": msg, "allow": true, "needCode": models.GetSetting("smtp_host") != "", "oauthMethods": enabledOAuthMethods(),
			"formUsername": username, "formEmail": email, "next": safeNextPath(r.PostFormValue("next")),
		})
	}

	if !usernameRe.MatchString(username) {
		q("用户名需为 3-20 位字母、数字、下划线或中文")
		return
	}
	// 管理员专享昵称不允许被注册，避免冒充官方身份
	if models.IsAdminNickname(username) {
		q("该名称为管理员专享，请更换用户名")
		return
	}
	if len(email) > 128 {
		q("邮箱长度超出限制")
		return
	}
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		q("邮箱格式不正确")
		return
	}
	if len(password) < 6 {
		q("密码至少 6 位")
		return
	}
	if len(password) > util.MaxPasswordBytes {
		q(fmt.Sprintf("密码最多 %d 字节", util.MaxPasswordBytes))
		return
	}
	if models.QueryInt("SELECT COUNT(1) FROM users WHERE username=?", username) > 0 {
		q("用户名已被占用")
		return
	}
	// SMTP 已配置则强制校验验证码；验证通过才标记 email_verified=1。
	emailVerified := 0
	var vid int64
	if models.GetSetting("smtp_host") != "" {
		key := "vcode:" + email
		var dbCode string
		var exp string
		err := database.DB.QueryRow(
			"SELECT id,code,expires FROM verifications WHERE email=? ORDER BY id DESC LIMIT 1", email).Scan(&vid, &dbCode, &exp)
		if err != nil || !codeValid(exp) {
			q("邮箱验证码错误或已过期")
			return
		}
		if dbCode != code {
			// 防爆破：同一邮箱连续错误 5 次即作废当前验证码，必须重新获取
			if codeTryBlocked(key) {
				_, _ = database.DB.Exec("DELETE FROM verifications WHERE id=?", vid)
				codeTryReset(key)
				q("验证码错误次数过多，请重新获取验证码")
				return
			}
			codeTryFail(key)
			q("邮箱验证码错误或已过期")
			return
		}
		codeTryReset(key)
		emailVerified = 1
	}
	hash := util.HashPassword(password)
	if hash == "" {
		q("密码处理失败，请更换密码后重试")
		return
	}
	// 新用户注册即获得 30 经验；当天登录奖励视为已领取，避免重复 +5。
	tx, err := database.DB.BeginTx(r.Context(), nil)
	if err != nil {
		q("注册失败，请稍后重试")
		return
	}
	defer tx.Rollback()
	if emailVerified == 1 {
		consumed, err := tx.Exec("DELETE FROM verifications WHERE id=? AND email=? AND code=?", vid, email, code)
		if err != nil {
			q("注册失败，请稍后重试")
			return
		}
		if n, err := consumed.RowsAffected(); err != nil || n != 1 {
			q("请重新获取邮箱验证码")
			return
		}
	}
	res, err := tx.Exec(
		"INSERT INTO users(username,email,password,status,exp,exp_login_day,email_verified,created_at) VALUES(?,?,?,1,30,?,?,?)",
		username, email, hash, models.Today(), emailVerified, models.Now())
	if err != nil {
		q("注册失败，请稍后重试")
		return
	}
	uid, err := res.LastInsertId()
	if err != nil || uid <= 0 || tx.Commit() != nil {
		q("注册失败，请稍后重试")
		return
	}
	plugin.Emit("user_registered", map[string]any{"user_id": uid, "username": username})
	setSessionCookie(w, r, "clv_user", uid, util.SessionRoleUser, 0, 30*24*time.Hour)
	rotateCSRFCookie(w, r)
	http.Redirect(w, r, safeNextPath(r.PostFormValue("next")), http.StatusSeeOther)
}

// codeValid 验证码 10 分钟有效期
func codeValid(expRFC string) bool {
	t, err := time.Parse(time.RFC3339, expRFC)
	return err == nil && time.Now().UTC().Before(t)
}

// RegisterCode 发送注册验证码（POST /api/register-code）
func RegisterCode(w http.ResponseWriter, r *http.Request) {
	// 关闭注册时不再发送验证码，避免被当作免费的任意邮箱轰炸通道。
	if models.GetSetting("allow_register") != "1" {
		fail(w, 403, "站点已关闭注册")
		return
	}
	host := models.GetSetting("smtp_host")
	if host == "" {
		fail(w, 400, "站点未配置邮箱服务，无需验证码")
		return
	}
	email := strings.TrimSpace(r.FormValue("email"))
	if len(email) > 128 {
		fail(w, 400, "邮箱长度超出限制")
		return
	}
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		fail(w, 400, "邮箱格式不正确")
		return
	}
	// 发码限流：同一邮箱 10 分钟内最多 3 次，同一 IP 10 分钟内最多 10 次，防 SMTP 轰炸
	ip := util.ClientIP(r)
	if !util.RateAllow("sendcode:"+ip, 10, 10*time.Minute) {
		fail(w, 429, "发送过于频繁，请稍后再试")
		return
	}
	if codeTryCount("send:"+email) >= 3 {
		fail(w, 429, "发送过于频繁，请稍后再试")
		return
	}
	if codeTryCount("sendip:"+ip) >= 10 {
		fail(w, 429, "发送过于频繁，请稍后再试")
		return
	}
	// 已注册邮箱不发送验证码，但统一返回成功，避免该接口变成邮箱枚举 oracle。
	if models.QueryInt("SELECT COUNT(1) FROM users WHERE email=?", email) > 0 {
		okJSON(w, map[string]any{"msg": "验证码已发送，请查收邮箱"})
		return
	}
	code := fmt.Sprintf("%06d", randomInt(1000000))
	// 同邮箱旧验证码作废，避免多条并存增加爆破面
	_, _ = database.DB.Exec("DELETE FROM verifications WHERE email=?", email)
	_, err := database.DB.Exec(
		"INSERT INTO verifications(email,code,expires) VALUES(?,?,?)",
		email, code, time.Now().UTC().Add(10*time.Minute).Format(time.RFC3339))
	if err != nil {
		fail(w, 500, "验证码生成失败")
		return
	}
	codeTryFail("send:" + email)
	codeTryFail("sendip:" + ip)
	err = mailer.SendCode(host, models.GetSetting("smtp_port"),
		models.GetSetting("smtp_user"), models.GetSetting("smtp_pass"),
		models.GetSetting("smtp_from"), email, code)
	if err != nil {
		util.Log("error", "验证码邮件发送失败: %v", err)
		fail(w, 500, "验证码发送失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"msg": "验证码已发送，请查收邮箱"})
}

// randomInt [0,n) 随机整数
func randomInt(n int) int {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	v := int(b[0])<<24 | int(b[1])<<16 | int(b[2])<<8 | int(b[3])
	if v < 0 {
		v = -v
	}
	return v % n
}

// urlQueryEscape 简单查询串转义
func urlQueryEscape(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "&", "%26"), "+", "%2B")
}
