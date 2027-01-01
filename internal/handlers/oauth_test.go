package handlers

import (
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

// setupOAuthTest 创建临时 SQLite 库并替换全局配置（测试结束恢复）。
func setupOAuthTest(t *testing.T) {
	t.Helper()
	root := t.TempDir()
	oldCfg := config.Cfg
	oldTmpl := Tmpl
	config.Cfg = config.Config{
		DataDir: root, UploadDir: filepath.Join(root, "uploads"),
		DBType: "sqlite", SQLitePath: filepath.Join(root, "oauth.db"),
		Installed: true, Secret: "oauth-handler-test-secret-0123456789",
	}
	if err := database.Connect(); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	// 模板由前端子代理提供；测试里放一个空模板集，校验失败路径不触发 nil 模板 panic。
	Tmpl = template.New("test")
	t.Cleanup(func() {
		Tmpl = oldTmpl
		config.Cfg = oldCfg
		if database.DB != nil {
			_ = database.DB.Close()
			database.DB = nil
		}
	})
	// 清空可能被其它测试留下的设置缓存值。
	for _, k := range []string{"suyan_appid", "suyan_appkey", "suyan_apiurl", "oauth_callback",
		"site_url", "smtp_host", "smtp_port", "smtp_user", "smtp_pass", "smtp_from", "allow_register"} {
		_ = models.SetSetting(k, "")
	}
}

func TestOAuthSealOpenAndExpiry(t *testing.T) {
	oldCfg := config.Cfg
	config.Cfg.Secret = "unit-test-secret-0123456789abcdef"
	t.Cleanup(func() { config.Cfg = oldCfg })

	st, sealed := newOAuthState("qq", oauthPurposeLogin, 0, "/post/1")
	if sealed == "" {
		t.Fatal("应能生成签名 state cookie")
	}
	var got oauthStatePayload
	if !oauthOpen("state", sealed, &got) {
		t.Fatal("签名 state 应校验通过")
	}
	if got.State != st.State || got.Provider != "qq" || got.Next != "/post/1" {
		t.Fatalf("state 内容不一致: %+v", got)
	}
	if _, ok := verifyOAuthState(sealed, st.State, "qq"); !ok {
		t.Fatal("合法 state 应通过校验")
	}
	// 篡改 / 用途不同 / 密钥不同
	if oauthOpen("pending", sealed, &got) {
		t.Fatal("不同 purpose 不应通过")
	}
	if _, ok := verifyOAuthState(sealed, "wrong-state", "qq"); ok {
		t.Fatal("state 不一致不应通过")
	}
	if _, ok := verifyOAuthState(sealed, st.State, "wx"); ok {
		t.Fatal("type 不一致不应通过")
	}
	repl := "0"
	if strings.HasSuffix(sealed, "0") {
		repl = "1"
	}
	tampered := sealed[:len(sealed)-1] + repl
	if oauthOpen("state", tampered, &got) {
		t.Fatal("篡改签名不应通过")
	}
	config.Cfg.Secret = "another-secret-0123456789abcdef"
	if oauthOpen("state", sealed, &got) {
		t.Fatal("不同密钥不应通过")
	}
	config.Cfg.Secret = "unit-test-secret-0123456789abcdef"

	// 过期
	expired := oauthStatePayload{State: "s", Provider: "qq", Purpose: oauthPurposeLogin, Exp: time.Now().Add(-time.Second).Unix()}
	if _, ok := verifyOAuthState(oauthSeal("state", expired), "s", "qq"); ok {
		t.Fatal("过期 state 不应通过")
	}
	// bind 必须带 uid
	badBind := oauthStatePayload{State: "s", Provider: "wx", Purpose: oauthPurposeBind, Exp: time.Now().Add(time.Minute).Unix()}
	if _, ok := verifyOAuthState(oauthSeal("state", badBind), "s", "wx"); ok {
		t.Fatal("bind state 缺少 uid 不应通过")
	}
	goodBind := oauthStatePayload{State: "s2", Provider: "wx", Purpose: oauthPurposeBind, UID: 7, Exp: time.Now().Add(time.Minute).Unix()}
	if _, ok := verifyOAuthState(oauthSeal("state", goodBind), "s2", "wx"); !ok {
		t.Fatal("合法 bind state 应通过")
	}
	// 无密钥时不得生成/校验 cookie
	config.Cfg.Secret = ""
	if _, sealed := newOAuthState("qq", oauthPurposeLogin, 0, "/"); sealed != "" {
		t.Fatal("无签名密钥时不应生成 cookie")
	}
	if oauthOpen("state", sealed, &got) {
		t.Fatal("空密钥不应校验通过")
	}
}

func TestOAuthCookieAttributes(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "http://example.com/", nil)
	w := httptest.NewRecorder()
	setOAuthCookie(w, req, oauthStateCookie, "v", 600)
	cs := w.Result().Cookies()
	if len(cs) != 1 {
		t.Fatalf("cookie 数量 = %d", len(cs))
	}
	c := cs[0]
	if c.Path != "/oauth" || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.MaxAge != 600 || c.Secure {
		t.Fatalf("cookie 属性不符: %+v", c)
	}
	w2 := httptest.NewRecorder()
	clearOAuthCookie(w2, req, oauthPendingCookie)
	c2 := w2.Result().Cookies()[0]
	if c2.MaxAge >= 0 || c2.Value != "" || c2.Path != "/oauth" {
		t.Fatalf("清理 cookie 属性不符: %+v", c2)
	}
}

func TestOAuthURLValidation(t *testing.T) {
	valid := []string{
		"https://u.suyanw.cn/connect.php?act=login",
		"https://jz-wall.top/oauth/callback",
		"https://example.com:8443/cb?x=1",
	}
	for _, u := range valid {
		if !validOAuthRedirectURL(u) {
			t.Errorf("应接受跳转地址 %q", u)
		}
	}
	if !validOAuthCallbackURL("https://jz-wall.top/oauth/callback") {
		t.Error("应接受 https 回调")
	}
	invalid := []string{
		"",
		"http://jz-wall.top/oauth/callback",
		"https://user:pass@jz-wall.top/cb",
		"https:///cb",
		"https://jz-wall.top/cb\r\nSet-Cookie: x=1",
		"javascript:alert(1)",
		"https://jz-wall.top/cb#frag",
	}
	for _, u := range invalid {
		if validOAuthCallbackURL(u) {
			t.Errorf("应拒绝回调地址 %q", u)
		}
	}
	for _, u := range []string{
		"",
		"http://u.suyanw.cn/connect.php",
		"https://user:pass@u.suyanw.cn/x",
		"https://u.suyanw.cn/a\r\nb",
		"https://",
		"javascript:alert(1)",
	} {
		if validOAuthRedirectURL(u) {
			t.Errorf("应拒绝跳转地址 %q", u)
		}
	}
	if validOAuthProvider("QQ") || validOAuthProvider("") || !validOAuthProvider("qq") || !validOAuthProvider("wx") {
		t.Fatal("provider 校验错误")
	}
	if oauthProviderName("qq") != "QQ" || oauthProviderName("wx") != "微信" {
		t.Fatal("providerName 映射错误")
	}
}

func TestOAuthSanitizeIdentity(t *testing.T) {
	long := strings.Repeat("昵", 200)
	if got := sanitizeOAuthText(long, 128); len([]rune(got)) != 128 {
		t.Fatalf("昵称应按 rune 截断到 128，实际 %d", len([]rune(got)))
	}
	if got := sanitizeOAuthText(" a\x00b\nc ", 128); got != "ab c" {
		t.Fatalf("控制字符清洗结果 = %q", got)
	}
	if got := sanitizeOAuthAvatar("javascript:alert(1)"); got != "" {
		t.Fatalf("javascript 头像应被拒绝: %q", got)
	}
	if got := sanitizeOAuthAvatar("http://example.com/a.png"); got != "http://example.com/a.png" {
		t.Fatal("http 头像应允许")
	}
	if got := sanitizeOAuthAvatar("https://example.com/" + strings.Repeat("a", 260)); got != "" {
		t.Fatal("超长头像应被拒绝")
	}
}

func TestOAuthBaseAndCallbackDerivation(t *testing.T) {
	setupOAuthTest(t)
	_ = models.SetSetting("suyan_apiurl", "")
	base, err := oauthAPIBase()
	if err != nil || base != "https://u.suyanw.cn/" {
		t.Fatalf("默认 API 地址 = %q, %v", base, err)
	}
	_ = models.SetSetting("suyan_apiurl", "https://example.com/api")
	if base, err := oauthAPIBase(); err != nil || base != "https://example.com/api/" {
		t.Fatalf("自定义 API 地址 = %q, %v", base, err)
	}
	_ = models.SetSetting("suyan_apiurl", "http://evil.example.com")
	if _, err := oauthAPIBase(); err == nil {
		t.Fatal("非 HTTPS 外网 API 地址应被拒绝")
	}
	_ = models.SetSetting("suyan_apiurl", "")

	// 回调由 site_url 派生（生产 https://jz-wall.top）
	_ = models.SetSetting("site_url", "https://jz-wall.top")
	_ = models.SetSetting("oauth_callback", "")
	cb, err := oauthCallbackURL()
	if err != nil || cb != "https://jz-wall.top/oauth/callback" {
		t.Fatalf("回调地址 = %q, %v", cb, err)
	}
	_ = models.SetSetting("site_url", "")
	if _, err := oauthCallbackURL(); err == nil {
		t.Fatal("site_url 为空且无 oauth_callback 时应报错（不得用请求 Host）")
	}
	_ = models.SetSetting("oauth_callback", "https://jz-wall.top/custom-cb")
	if cb, err := oauthCallbackURL(); err != nil || cb != "https://jz-wall.top/custom-cb" {
		t.Fatalf("oauth_callback 覆盖 = %q, %v", cb, err)
	}
	_ = models.SetSetting("oauth_callback", "http://jz-wall.top/custom-cb")
	if _, err := oauthCallbackURL(); err == nil {
		t.Fatal("非 https 的 oauth_callback 应被拒绝")
	}
}

func TestOAuthProviderCallNoLeakNoRedirect(t *testing.T) {
	const appkey = "dummy-appkey-should-never-leak-123"
	var secondHit int32
	second := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&secondHit, 1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"code":0}`))
	}))
	defer second.Close()

	var gotQuery url.Values
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.Query()
		switch gotQuery.Get("mode") {
		case "redirect":
			http.Redirect(w, r, second.URL+"/steal?appkey="+appkey, http.StatusFound)
			return
		case "error":
			w.WriteHeader(http.StatusInternalServerError)
			return
		default:
			_, _ = w.Write([]byte(`{"code":0,"msg":"ok","type":"qq","social_uid":12345678901234567890,"faceimg":"https://example.com/a.png","nickname":"昵称"}`))
		}
	}))
	defer provider.Close()

	req := httptest.NewRequest(http.MethodGet, "http://example.com/", nil)
	params := url.Values{"appkey": {appkey}, "appid": {"dummy-appid"}, "type": {"qq"}, "mode": {"ok"}}
	m, err := oauthCall(req, provider.URL+"/", "callback", params)
	if err != nil {
		t.Fatalf("正常响应解析失败: %v", err)
	}
	if gotQuery.Get("appkey") != appkey || gotQuery.Get("act") != "callback" {
		t.Fatalf("请求参数异常: %v", gotQuery)
	}
	if oauthMapInt(m, "code") != 0 || oauthMapStr(m, "social_uid") != "12345678901234567890" {
		t.Fatalf("响应解析异常（数字 social_uid 应转字符串）: %v", m)
	}

	// 上游 3xx 不得被跟随（避免把 appkey 转发到其它主机）
	params.Set("mode", "redirect")
	if _, err := oauthCall(req, provider.URL+"/", "callback", params); err == nil {
		t.Fatal("3xx 应视为失败")
	}
	if atomic.LoadInt32(&secondHit) != 0 {
		t.Fatal("不得跟随第三方重定向")
	}

	// 上游错误时返回的错误文本不得包含 appkey
	params.Set("mode", "error")
	if _, err := oauthCall(req, provider.URL+"/", "callback", params); err == nil {
		t.Fatal("500 应返回错误")
	} else if strings.Contains(err.Error(), appkey) || strings.Contains(err.Error(), "appkey") {
		t.Fatalf("错误信息泄露了 appkey/URL: %v", err)
	}

	// 网络错误（连接被拒绝）同样不得包含 appkey
	badBase := "http://127.0.0.1:1/"
	if _, err := oauthCall(req, badBase, "callback", params); err == nil {
		t.Fatal("连接失败应返回错误")
	} else if strings.Contains(err.Error(), appkey) {
		t.Fatalf("网络错误泄露了 appkey: %v", err)
	}
}

func TestOAuthCallbackLoginFlow(t *testing.T) {
	setupOAuthTest(t)
	const appkey = "dummy-appkey-login-flow"
	var provider *httptest.Server
	provider = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("act") != "callback" || q.Get("appkey") != appkey || q.Get("type") != "qq" {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if q.Get("code") == "new-code" {
			_, _ = w.Write([]byte(`{"code":0,"type":"qq","social_uid":"new-uid-1","nickname":"新用户","faceimg":"javascript:alert(1)"}`))
			return
		}
		_, _ = w.Write([]byte(`{"code":0,"type":"qq","social_uid":"888888","nickname":"小Q","faceimg":"https://example.com/q.png"}`))
	}))
	defer provider.Close()
	_ = models.SetSetting("suyan_appid", "dummy-appid")
	_ = models.SetSetting("suyan_appkey", appkey)
	_ = models.SetSetting("suyan_apiurl", provider.URL)
	_ = models.SetSetting("site_url", "https://jz-wall.top")

	res, err := database.DB.Exec("INSERT INTO users(username,email,password,status,exp,email_verified,created_at) VALUES('qquser','qquser@example.com','x',1,0,1,?)", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, _ := res.LastInsertId()
	if err := models.CreateOAuthIdentity(uid, "qq", "888888", "小Q", ""); err != nil {
		t.Fatal(err)
	}

	doCallback := func(q url.Values, st *oauthStatePayload, sealed string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/oauth/callback?"+q.Encode(), nil)
		req.AddCookie(&http.Cookie{Name: oauthStateCookie, Value: sealed})
		w := httptest.NewRecorder()
		OAuthCallback(w, req)
		return w
	}
	st, sealed := newOAuthState("qq", oauthPurposeLogin, 0, "/post/42")
	w := doCallback(url.Values{"type": {"qq"}, "code": {"auth-code"}, "state": {st.State}}, st, sealed)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "/post/42" {
		t.Fatalf("已绑定用户 OAuth 登录应重定向 next，实际 %d %q", w.Code, w.Header().Get("Location"))
	}
	var gotSession, gotCleared bool
	for _, c := range w.Result().Cookies() {
		if c.Name == "clv_user" && c.Value != "" {
			gotSession = true
		}
		if c.Name == oauthStateCookie && c.MaxAge < 0 {
			gotCleared = true
		}
	}
	if !gotSession || !gotCleared {
		t.Fatalf("应写入会话并清除 state cookie: session=%v cleared=%v", gotSession, gotCleared)
	}
	if got := models.QueryInt("SELECT exp FROM users WHERE id=?", uid); got != 5 {
		t.Fatalf("OAuth 登录应发放每日登录经验，实际 exp=%d", got)
	}

	// state 不匹配 → 登录页错误，不建立会话
	st2, sealed2 := newOAuthState("qq", oauthPurposeLogin, 0, "/post/42")
	w = doCallback(url.Values{"type": {"qq"}, "code": {"auth-code"}, "state": {"deadbeef"}}, st2, sealed2)
	if w.Code != http.StatusFound || !strings.HasPrefix(w.Header().Get("Location"), "/login?err=") {
		t.Fatalf("state 不匹配应重定向登录错误页: %d %q", w.Code, w.Header().Get("Location"))
	}

	// 未绑定 + 允许注册 → /oauth/complete 并设置 pending cookie
	_ = models.SetSetting("allow_register", "1")
	st3, sealed3 := newOAuthState("qq", oauthPurposeLogin, 0, "/search?q=1")
	w = doCallback(url.Values{"type": {"qq"}, "code": {"new-code"}, "state": {st3.State}}, st3, sealed3)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "/oauth/complete" {
		t.Fatalf("未绑定应进入 /oauth/complete: %d %q", w.Code, w.Header().Get("Location"))
	}
	var pendingVal string
	for _, c := range w.Result().Cookies() {
		if c.Name == oauthPendingCookie {
			pendingVal = c.Value
		}
	}
	var pp oauthPendingPayload
	if pendingVal == "" || !oauthOpen("pending", pendingVal, &pp) {
		t.Fatal("应设置有效的 pending 签名 cookie")
	}
	if pp.Provider != "qq" || pp.SocialUID != "new-uid-1" || pp.Next != "/search?q=1" || pp.Avatar != "" {
		t.Fatalf("pending 内容异常: %+v", pp)
	}

	// 未绑定 + 关闭注册 → 登录页错误
	_ = models.SetSetting("allow_register", "0")
	st4, sealed4 := newOAuthState("qq", oauthPurposeLogin, 0, "/")
	w = doCallback(url.Values{"type": {"qq"}, "code": {"new-code"}, "state": {st4.State}}, st4, sealed4)
	if w.Code != http.StatusFound || !strings.HasPrefix(w.Header().Get("Location"), "/login?err=") {
		t.Fatalf("关闭注册时不应进入注册: %d %q", w.Code, w.Header().Get("Location"))
	}
}

func TestOAuthCallbackBindRequiresVerifiedEmail(t *testing.T) {
	setupOAuthTest(t)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"code":0,"type":"wx","social_uid":"wx-uid-1","nickname":"微信用户","faceimg":"https://example.com/w.png"}`))
	}))
	defer provider.Close()
	_ = models.SetSetting("suyan_appid", "dummy-appid")
	_ = models.SetSetting("suyan_appkey", "dummy-appkey-bind")
	_ = models.SetSetting("suyan_apiurl", provider.URL)
	_ = models.SetSetting("site_url", "https://jz-wall.top")

	res, err := database.DB.Exec("INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES('bindme','oauth-wx-deadbeef@oauth.local','x',1,0,?)", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, _ := res.LastInsertId()
	// 构造已登录会话（与 setSessionCookie 相同格式）
	session := util.SignSessionRoleVersion(uid, util.SessionRoleUser, 0, time.Hour)

	doBind := func(st *oauthStatePayload, sealed string) *httptest.ResponseRecorder {
		q := url.Values{"type": {"wx"}, "code": {"auth-code"}, "state": {st.State}}
		req := httptest.NewRequest(http.MethodGet, "/oauth/callback?"+q.Encode(), nil)
		req.AddCookie(&http.Cookie{Name: oauthStateCookie, Value: sealed})
		req.AddCookie(&http.Cookie{Name: "clv_user", Value: session})
		w := httptest.NewRecorder()
		OAuthCallback(w, req)
		return w
	}
	st, sealed := newOAuthState("wx", oauthPurposeBind, uid, "/u/"+int64ToStr(uid))
	w := doBind(st, sealed)
	loc := w.Header().Get("Location")
	if w.Code != http.StatusFound || !strings.HasPrefix(loc, "/u/"+int64ToStr(uid)+"?err=") || !strings.HasSuffix(loc, "#account-bind") {
		t.Fatalf("未验证邮箱用户绑定时必须被服务端拒绝: %d %q", w.Code, loc)
	}
	if models.GetOAuthIdentity("wx", "wx-uid-1") != nil {
		t.Fatal("未验证邮箱时不得写入绑定关系")
	}

	// 验证邮箱后允许绑定
	if _, err := database.DB.Exec("UPDATE users SET email='bindme@example.com', email_verified=1 WHERE id=?", uid); err != nil {
		t.Fatal(err)
	}
	st2, sealed2 := newOAuthState("wx", oauthPurposeBind, uid, "")
	w = doBind(st2, sealed2)
	loc = w.Header().Get("Location")
	if w.Code != http.StatusFound || loc != "/u/"+int64ToStr(uid)+"?ok=bind-wx#account-bind" {
		t.Fatalf("已验证邮箱应绑定成功: %d %q", w.Code, loc)
	}
	if it := models.GetOAuthIdentity("wx", "wx-uid-1"); it == nil || it.UserID != uid {
		t.Fatalf("绑定关系未写入: %+v", it)
	}
	// 该第三方账号再绑定其他用户 → 拒绝
	res2, _ := database.DB.Exec("INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES('other','other@example.com','x',1,1,?)", models.Now())
	uid2, _ := res2.LastInsertId()
	session2 := util.SignSessionRoleVersion(uid2, util.SessionRoleUser, 0, time.Hour)
	st3, sealed3 := newOAuthState("wx", oauthPurposeBind, uid2, "")
	req := httptest.NewRequest(http.MethodGet, "/oauth/callback?"+url.Values{"type": {"wx"}, "code": {"auth-code"}, "state": {st3.State}}.Encode(), nil)
	req.AddCookie(&http.Cookie{Name: oauthStateCookie, Value: sealed3})
	req.AddCookie(&http.Cookie{Name: "clv_user", Value: session2})
	w = httptest.NewRecorder()
	OAuthCallback(w, req)
	if loc := w.Header().Get("Location"); !strings.Contains(loc, "err=") || strings.Contains(loc, "ok=") {
		t.Fatalf("已绑定其他账号的第三方身份不应再次绑定: %q", loc)
	}
}

func TestOAuthCompleteSubmitCreatesAccount(t *testing.T) {
	setupOAuthTest(t)
	_ = models.SetSetting("allow_register", "1")

	pending := &oauthPendingPayload{
		Provider: "wx", SocialUID: "wx-uid-new", Nickname: "微信昵称",
		Avatar: "https://example.com/a.png", Next: "/post/7",
		Exp: time.Now().Add(10 * time.Minute).Unix(),
	}
	sealed := oauthSeal("pending", pending)
	if sealed == "" {
		t.Fatal("pending cookie 生成失败")
	}
	var reqSeq int32
	submit := func(username, password, confirm, cookieVal string) *httptest.ResponseRecorder {
		form := url.Values{"username": {username}, "password": {password}, "confirm": {confirm}}
		req := httptest.NewRequest(http.MethodPost, "/oauth/complete", strings.NewReader(form.Encode()))
		// 每次请求使用不同客户端 IP，避免进程内注册限流（5 次/小时）影响重复测试。
		req.RemoteAddr = fmt.Sprintf("10.%d.%d.%d:1234",
			int(time.Now().UnixNano()>>8)&0xff, int(atomic.AddInt32(&reqSeq, 1))&0xff, 200)
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		if cookieVal != "" {
			req.AddCookie(&http.Cookie{Name: oauthPendingCookie, Value: cookieVal})
		}
		w := httptest.NewRecorder()
		OAuthCompleteSubmit(w, req)
		return w
	}
	// 校验失败不应创建账号
	for _, tc := range []struct{ name, user, pass, confirm string }{
		{"bad-username", "x", "secret123", "secret123"},
		{"pwd-mismatch", "alice", "secret123", "secret456"},
		{"short-pwd", "alice", "123", "123"},
	} {
		w := submit(tc.user, tc.pass, tc.confirm, sealed)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: 校验失败应重新渲染表单，实际 %d", tc.name, w.Code)
		}
		if n := models.QueryInt("SELECT COUNT(1) FROM users WHERE username=?", tc.user); n != 0 {
			t.Fatalf("%s: 校验失败不得创建用户", tc.name)
		}
	}

	w := submit("alice", "secret123", "secret123", sealed)
	if w.Code != http.StatusSeeOther || w.Header().Get("Location") != "/post/7" {
		t.Fatalf("OAuth 注册成功应重定向 next: %d %q", w.Code, w.Header().Get("Location"))
	}
	u := models.GetUserByID(models.QueryInt("SELECT id FROM users WHERE username='alice'"))
	if u == nil {
		t.Fatal("OAuth 注册未创建用户")
	}
	if u.Email != models.OAuthPlaceholderEmail("wx", "wx-uid-new") || !models.IsOAuthPlaceholderEmail(u.Email) {
		t.Fatalf("应使用占位邮箱: %q", u.Email)
	}
	if u.EmailVerified != 0 {
		t.Fatalf("OAuth 注册用户 email_verified 应为 0，实际 %d", u.EmailVerified)
	}
	if u.Exp != 30 || u.Status != 1 {
		t.Fatalf("新用户初始状态异常: exp=%d status=%d", u.Exp, u.Status)
	}
	if it := models.GetOAuthIdentity("wx", "wx-uid-new"); it == nil || it.UserID != u.ID {
		t.Fatalf("未写入 oauth_identities: %+v", it)
	}
	// 密码可正常校验（可用账号密码登录）
	hash, ok := models.GetUserPassword(u.ID)
	if !ok || !util.CheckPassword(hash, "secret123") {
		t.Fatal("设置的密码应可校验")
	}
	var gotSession, gotPendingCleared bool
	for _, c := range w.Result().Cookies() {
		if c.Name == "clv_user" && c.Value != "" {
			gotSession = true
		}
		if c.Name == oauthPendingCookie && c.MaxAge < 0 {
			gotPendingCleared = true
		}
	}
	if !gotSession || !gotPendingCleared {
		t.Fatalf("成功后应写入会话并清除 pending: session=%v cleared=%v", gotSession, gotPendingCleared)
	}

	// 同一第三方账号不能重复注册：pending 仍有效但身份已被占用
	sealed2 := oauthSeal("pending", pending)
	w = submit("bob", "secret123", "secret123", sealed2)
	if models.QueryInt("SELECT COUNT(1) FROM users WHERE username='bob'") != 0 {
		t.Fatal("已绑定的第三方账号不得再创建新账号")
	}
	// 过期 pending → 重定向登录页
	expired := *pending
	expired.Exp = time.Now().Add(-time.Second).Unix()
	w = submit("bob", "secret123", "secret123", oauthSeal("pending", &expired))
	if w.Code != http.StatusFound || !strings.HasPrefix(w.Header().Get("Location"), "/login?err=") {
		t.Fatalf("过期 pending 应重定向登录错误页: %d %q", w.Code, w.Header().Get("Location"))
	}
}

func TestOAuthAccountInfoAndNotice(t *testing.T) {
	setupOAuthTest(t)
	_ = models.SetSetting("smtp_host", "smtp.example.com")
	_ = models.SetSetting("suyan_appid", "dummy-appid")
	_ = models.SetSetting("suyan_appkey", "dummy-appkey")
	res, err := database.DB.Exec("INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES('acct','oauth-qq-xyz@oauth.local','x',1,0,?)", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, _ := res.LastInsertId()
	if err := models.CreateOAuthIdentity(uid, "qq", "qq-uid", "", ""); err != nil {
		t.Fatal(err)
	}
	u := models.GetUserByID(uid)
	acct := oauthAccountInfo(u)
	if acct["Email"] != "" {
		t.Fatalf("占位邮箱应按空展示: %v", acct["Email"])
	}
	if acct["EmailVerified"] != false || !acct["Bound"].(map[string]bool)["qq"] || acct["Bound"].(map[string]bool)["wx"] ||
		acct["OAuthEnabled"] != true || acct["SMTPConfigured"] != true {
		t.Fatalf("account 字段不符: %v", acct)
	}
	_, _ = database.DB.Exec("UPDATE users SET email='real@example.com', email_verified=1 WHERE id=?", uid)
	acct = oauthAccountInfo(models.GetUserByID(uid))
	if acct["Email"] != "real@example.com" || acct["EmailVerified"] != true {
		t.Fatalf("真实邮箱应展示并标记已验证: %v", acct)
	}
	if profileNotice("email") != "邮箱已验证并绑定成功" || profileNotice("bind-qq") != "QQ 已绑定" ||
		profileNotice("bind-wx") != "微信 已绑定" || profileNotice("other") != "" {
		t.Fatal("profileNotice 文案不符")
	}
}

func TestValidateBindEmail(t *testing.T) {
	setupOAuthTest(t)
	res, _ := database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('me','me@example.com','x',1,?)", models.Now())
	uid, _ := res.LastInsertId()
	_, _ = database.DB.Exec("INSERT INTO users(username,email,password,status,created_at) VALUES('taken','taken@example.com','x',1,?)", models.Now())
	u := models.GetUserByID(uid)
	cases := []struct{ in, wantErr string }{
		{"", "请输入邮箱"},
		{strings.Repeat("a", 130) + "@x.com", "邮箱长度超出限制"},
		{"not-an-email", "邮箱格式不正确"},
		{"x@oauth.local", "不能绑定占位邮箱"},
		{"oauth-qq-abc@oauth.local", "不能绑定占位邮箱"},
		{"taken@example.com", "该邮箱已被其他账号使用"},
		{"new@example.com", ""},
		{"me@example.com", ""}, // 自己的邮箱允许重新验证
	}
	for _, c := range cases {
		_, msg := validateBindEmail(u, c.in)
		if msg != c.wantErr {
			t.Errorf("validateBindEmail(%q) = %q, want %q", c.in, msg, c.wantErr)
		}
	}
}

func TestOAuthPickLoginURL(t *testing.T) {
	const (
		desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
		macUA     = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
		androidUA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
		iphoneUA  = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
		ipadUA    = "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
		appUA     = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.0.0 Mobile Safari/537.36 JZPulseApp/1.0.4"
		appOnlyUA = "JZPulseApp/1.0.4"
		urlV      = "https://u.suyanw.cn/jump.php?client=0"
		qrV       = "https://u.suyanw.cn/jump.php?client=1"
	)
	pick := func(ua, provider string, resp map[string]any) string {
		req := httptest.NewRequest(http.MethodGet, "/oauth/login", nil)
		req.Header.Set("User-Agent", ua)
		return oauthPickLoginURL(req, provider, resp)
	}
	withQR := map[string]any{"code": "0", "url": urlV, "qrcode": qrV}
	cases := []struct {
		name, ua, provider, want string
	}{
		{"desktop-windows-wx", desktopUA, "wx", qrV},
		{"desktop-mac-wx", macUA, "wx", qrV},
		{"default-ua-wx", "", "wx", qrV}, // httptest 默认 UA 非移动 → 桌面
		{"uppercase-mobile-wx", "Mozilla/5.0 (LINUX; ANDROID 14) MOBILE", "wx", urlV},
		{"android-wx", androidUA, "wx", urlV},
		{"iphone-wx", iphoneUA, "wx", urlV},
		{"ipad-wx", ipadUA, "wx", urlV},
		{"app-webview-wx", appUA, "wx", urlV},
		{"app-only-ua-wx", appOnlyUA, "wx", urlV},
		{"desktop-qq", desktopUA, "qq", urlV},
		{"mobile-qq", androidUA, "qq", urlV},
	}
	for _, c := range cases {
		if got := pick(c.ua, c.provider, withQR); got != c.want {
			t.Errorf("%s: oauthPickLoginURL = %q, want %q", c.name, got, c.want)
		}
	}
	// qrcode 缺失 → 回退 url
	if got := pick(desktopUA, "wx", map[string]any{"code": "0", "url": urlV}); got != urlV {
		t.Errorf("qrcode 缺失应回退 url: %q", got)
	}
	// qrcode 空白 → 回退 url
	if got := pick(desktopUA, "wx", map[string]any{"code": "0", "url": urlV, "qrcode": "   "}); got != urlV {
		t.Errorf("qrcode 空白应回退 url: %q", got)
	}
	// qrcode 非法（非 https / userinfo / CRLF / javascript）→ 回退 url
	for _, bad := range []string{
		"http://u.suyanw.cn/jump.php?client=1",
		"javascript:alert(1)",
		"https://user:pass@u.suyanw.cn/x",
		"https://u.suyanw.cn/x\r\nSet-Cookie: a=1",
		"https:///x",
	} {
		if got := pick(desktopUA, "wx", map[string]any{"code": "0", "url": urlV, "qrcode": bad}); got != urlV {
			t.Errorf("非法 qrcode %q 应回退 url，实际 %q", bad, got)
		}
	}
	// qrcode 非法且 url 也非法时返回 url（由调用方统一校验报错）
	if got := pick(desktopUA, "wx", map[string]any{"code": "0", "url": "bad", "qrcode": "also-bad"}); got != "bad" {
		t.Errorf("qrcode 非法时应返回原始 url 供调用方校验: %q", got)
	}
}

func TestOAuthLoginAndBindUseQRCodeOnDesktopWX(t *testing.T) {
	setupOAuthTest(t)
	var hits int32
	var mode int32 // 0=正常, 1=qrcode 缺失, 2=qrcode 非法, 3=通道未配置
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		typ := r.URL.Query().Get("type")
		qr := "https://example.com/" + typ + "/qr"
		switch atomic.LoadInt32(&mode) {
		case 1:
			qr = ""
		case 2:
			qr = "javascript:alert(1)"
		case 3:
			atomic.AddInt32(&hits, 1)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": -1, "msg": "当前登录方式未配置密钥"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"code": 0, "msg": "ok", "type": typ,
			"url": "https://example.com/" + typ + "/url", "qrcode": qr,
		})
	}))
	defer provider.Close()
	_ = models.SetSetting("suyan_appid", "dummy-appid")
	_ = models.SetSetting("suyan_appkey", "dummy-appkey-qr")
	_ = models.SetSetting("suyan_apiurl", provider.URL)
	_ = models.SetSetting("site_url", "https://jz-wall.top")

	const (
		desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
		androidUA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
		iphoneUA  = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
		appUA     = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.0.0 Mobile Safari/537.36 JZPulseApp/1.0.4"
	)

	loginLoc := func(providerType, ua string) string {
		req := httptest.NewRequest(http.MethodGet, "/oauth/login?type="+providerType+"&next=/compose", nil)
		req.Header.Set("User-Agent", ua)
		w := httptest.NewRecorder()
		OAuthLogin(w, req)
		if w.Code != http.StatusFound {
			t.Fatalf("/oauth/login(%s) code=%d", providerType, w.Code)
		}
		return w.Header().Get("Location")
	}
	for _, c := range []struct {
		name, provider, ua string
		mode               int32
		want               string
	}{
		{"desktop-alipay", "alipay", desktopUA, 0, "https://example.com/alipay/qr"},
		{"desktop-github", "github", desktopUA, 0, "https://example.com/github/url"},
		{"desktop-douyin", "douyin", desktopUA, 0, "https://example.com/douyin/url"},
		{"desktop-microsoft", "microsoft", desktopUA, 0, "https://example.com/microsoft/url"},
		{"desktop-google", "google", desktopUA, 0, "https://example.com/google/url"},
		{"desktop-wx-qrcode", "wx", desktopUA, 0, "https://example.com/wx/qr"},
		{"android-wx-url", "wx", androidUA, 0, "https://example.com/wx/url"},
		{"iphone-wx-url", "wx", iphoneUA, 0, "https://example.com/wx/url"},
		{"app-wx-url", "wx", appUA, 0, "https://example.com/wx/url"},
		{"desktop-qq-url", "qq", desktopUA, 0, "https://example.com/qq/url"},
		{"desktop-wx-missing-qr", "wx", desktopUA, 1, "https://example.com/wx/url"},
		{"desktop-wx-invalid-qr", "wx", desktopUA, 2, "https://example.com/wx/url"},
	} {
		atomic.StoreInt32(&mode, c.mode)
		if got := loginLoc(c.provider, c.ua); got != c.want {
			t.Errorf("%s: /oauth/login Location = %q, want %q", c.name, got, c.want)
		}
	}
	atomic.StoreInt32(&mode, 0)

	// OAuthBind 应用同一套选择逻辑（需要已登录且邮箱已验证用户）
	res, err := database.DB.Exec("INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES('qruser','qr@example.com','x',1,1,?)", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, _ := res.LastInsertId()
	sess := util.SignSessionRoleVersion(uid, util.SessionRoleUser, 0, time.Hour)
	bindLoc := func(providerType, ua string) string {
		req := httptest.NewRequest(http.MethodGet, "/oauth/bind?type="+providerType, nil)
		req.Header.Set("User-Agent", ua)
		req.AddCookie(&http.Cookie{Name: "clv_user", Value: sess})
		w := httptest.NewRecorder()
		OAuthBind(w, req)
		if w.Code != http.StatusFound {
			t.Fatalf("/oauth/bind(%s) code=%d", providerType, w.Code)
		}
		return w.Header().Get("Location")
	}
	for _, c := range []struct {
		name, provider, ua string
		mode               int32
		want               string
	}{
		{"desktop-wx-qrcode", "wx", desktopUA, 0, "https://example.com/wx/qr"},
		{"android-wx-url", "wx", androidUA, 0, "https://example.com/wx/url"},
		{"app-wx-url", "wx", appUA, 0, "https://example.com/wx/url"},
		{"desktop-qq-url", "qq", desktopUA, 0, "https://example.com/qq/url"},
		{"desktop-wx-missing-qr", "wx", desktopUA, 1, "https://example.com/wx/url"},
		{"desktop-wx-invalid-qr", "wx", desktopUA, 2, "https://example.com/wx/url"},
	} {
		atomic.StoreInt32(&mode, c.mode)
		if got := bindLoc(c.provider, c.ua); got != c.want {
			t.Errorf("%s: /oauth/bind Location = %q, want %q", c.name, got, c.want)
		}
	}
	atomic.StoreInt32(&mode, 3)
	login, _ := url.Parse(loginLoc("wx", desktopUA))
	bind, _ := url.Parse(bindLoc("wx", desktopUA))
	if login.Path != "/login" || login.Query().Get("next") != "/compose" || !strings.Contains(login.Query().Get("err"), "微信授权服务暂不可用") || bind.Fragment != "account-bind" || !strings.Contains(bind.Query().Get("bind_err"), "本次未绑定") || atomic.LoadInt32(&hits) != 2 {
		t.Fatalf("通道未配置时每次只请求一次，并在原入口提示：%v %v hits=%d", login, bind, hits)
	}
	atomic.StoreInt32(&mode, 0)
	if got := bindLoc("wx", desktopUA); got != "https://example.com/wx/qr" {
		t.Fatal("通道恢复后应立即可用")
	}
}

func TestOAuthLoginRetriesTransientProviderFailures(t *testing.T) {
	setupOAuthTest(t)
	_ = models.SetSetting("suyan_appid", "dummy-appid")
	_ = models.SetSetting("suyan_appkey", "dummy-appkey-retry")
	_ = models.SetSetting("site_url", "https://jz-wall.top")

	var hits int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if atomic.AddInt32(&hits, 1) < oauthLoginAttempts {
			_ = json.NewEncoder(w).Encode(map[string]any{"code": -1, "msg": "上游暂时失败"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"code": 0, "type": "qq", "url": "https://example.com/qq/authorize",
		})
	}))
	defer provider.Close()
	_ = models.SetSetting("suyan_apiurl", provider.URL)

	req := httptest.NewRequest(http.MethodGet, "/oauth/login?type=qq", nil)
	w := httptest.NewRecorder()
	OAuthLogin(w, req)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "https://example.com/qq/authorize" {
		t.Fatalf("重试后应成功跳转: code=%d loc=%q", w.Code, w.Header().Get("Location"))
	}
	if n := atomic.LoadInt32(&hits); n != oauthLoginAttempts {
		t.Fatalf("应尝试 %d 次，实际 %d", oauthLoginAttempts, n)
	}

	// 所有尝试都失败时，应返回友好错误且清理 state Cookie。
	atomic.StoreInt32(&hits, 0)
	failProvider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		_ = json.NewEncoder(w).Encode(map[string]any{"code": -1, "msg": "上游暂时失败"})
	}))
	defer failProvider.Close()
	_ = models.SetSetting("suyan_apiurl", failProvider.URL)
	req2 := httptest.NewRequest(http.MethodGet, "/oauth/login?type=qq", nil)
	w2 := httptest.NewRecorder()
	OAuthLogin(w2, req2)
	if w2.Code != http.StatusFound || !strings.HasPrefix(w2.Header().Get("Location"), "/login?err=") {
		t.Fatalf("持续失败应跳转登录错误: code=%d loc=%q", w2.Code, w2.Header().Get("Location"))
	}
	if n := atomic.LoadInt32(&hits); n != oauthLoginAttempts {
		t.Fatalf("持续失败应尝试 %d 次，实际 %d", oauthLoginAttempts, n)
	}
	var lastState *http.Cookie
	for _, c := range w2.Result().Cookies() {
		if c.Name == oauthStateCookie {
			lastState = c
		}
	}
	if lastState == nil || lastState.MaxAge >= 0 {
		t.Fatalf("失败后应清理 state Cookie: %+v", lastState)
	}
}
