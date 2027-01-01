// 素颜聚合登录：OAuth 登录、绑定第三方账号与首次 OAuth 注册。
// 凭据仅从 settings（suyan_appid/suyan_appkey/suyan_apiurl/oauth_callback）读取，
// 任何日志、错误与重定向都不得输出 appkey 或含 appkey 的请求 URL。
package handlers

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/plugin"
	"clearlove/internal/util"
)

const (
	oauthStateCookie     = "clv_oauth_state"
	oauthPendingCookie   = "clv_oauth_pending"
	oauthStateTTL        = 10 * time.Minute
	oauthPendingTTL      = 15 * time.Minute
	oauthHTTPTimeout     = 15 * time.Second
	oauthLoginAttempts   = 3
	oauthLoginRetryDelay = 600 * time.Millisecond
	oauthDefaultAPIURL   = "https://u.suyanw.cn/"

	oauthPurposeLogin = "login"
	oauthPurposeBind  = "bind"
)

// oauthStatePayload 保存在签名 Cookie 中的授权上下文。
type oauthStatePayload struct {
	State    string `json:"s"`
	Provider string `json:"p"`
	Purpose  string `json:"u"`
	Next     string `json:"n"`
	UID      int64  `json:"uid,omitempty"`
	Exp      int64  `json:"e"`
}

// oauthPendingPayload 第三方账号尚未绑定任何用户时的待注册信息（15 分钟有效）。
type oauthPendingPayload struct {
	Provider  string `json:"p"`
	SocialUID string `json:"uid"`
	Nickname  string `json:"nick"`
	Avatar    string `json:"av"`
	Next      string `json:"next"`
	Exp       int64  `json:"e"`
}

// ---------- 配置读取 ----------

type oauthMethod struct{ ID, Name string }

var oauthMethods = []oauthMethod{
	{"wx", "微信"}, {"qq", "QQ"}, {"alipay", "支付宝"}, {"github", "GitHub"},
	{"google", "谷歌"}, {"douyin", "抖音"}, {"microsoft", "微软"},
}

func validOAuthProvider(p string) bool { return oauthProviderName(p) != "" }

func oauthProviderName(p string) string {
	for _, m := range oauthMethods {
		if m.ID == p {
			return m.Name
		}
	}
	return ""
}

func enabledOAuthMethods() []oauthMethod {
	if !oauthConfigured() {
		return nil
	}
	return oauthMethods
}

// oauthConfigured appid 与 appkey 均已配置时才启用聚合登录。
func oauthConfigured() bool {
	return strings.TrimSpace(models.GetSetting("suyan_appid")) != "" &&
		strings.TrimSpace(models.GetSetting("suyan_appkey")) != ""
}

// oauthAPIBase 返回聚合登录 API 基础地址（以 / 结尾）。空则默认官方地址。
func oauthAPIBase() (string, error) {
	raw := strings.TrimSpace(models.GetSetting("suyan_apiurl"))
	if raw == "" {
		raw = oauthDefaultAPIURL
	}
	if util.SecureRemoteURL(raw) != nil {
		return "", errors.New("聚合登录接口地址无效")
	}
	return strings.TrimRight(raw, "/") + "/", nil
}

// validOAuthCallbackURL 回调地址必须是合法 https URL（带 host、无 userinfo/CRLF/片段）。
func validOAuthCallbackURL(raw string) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 512 || strings.ContainsAny(raw, "\r\n\x00\t") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" || u.Hostname() == "" ||
		u.User != nil || u.Fragment != "" {
		return false
	}
	return true
}

// oauthCallbackURL 返回第三方回调地址。优先 settings.oauth_callback；
// 为空时由后台 site_url 派生（绝不使用请求 Host，防 Host 头投毒）。
func oauthCallbackURL() (string, error) {
	raw := strings.TrimSpace(models.GetSetting("oauth_callback"))
	if raw != "" {
		if !validOAuthCallbackURL(raw) {
			return "", errors.New("聚合登录回调地址无效")
		}
		return raw, nil
	}
	base := passwordResetBaseURL()
	if base == "" {
		return "", errors.New("站点地址（site_url）未配置")
	}
	return base + "/oauth/callback", nil
}

// validOAuthRedirectURL 校第三方返回的跳转地址：必须为 https、带 host、无 userinfo/CRLF。
func validOAuthRedirectURL(raw string) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 2048 || strings.ContainsAny(raw, "\r\n\x00\t") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" || u.Hostname() == "" || u.User != nil {
		return false
	}
	return true
}

// oauthClientUsesQRCode 判断当前请求是否为桌面网页（非移动 UA 且非 JZPulseApp WebView）。
// 移动端与 App 内 WebView 可直接用 url 拉起微信，桌面浏览器才需要扫码页。
func oauthClientUsesQRCode(r *http.Request) bool {
	ua := strings.ToLower(r.UserAgent())
	if strings.Contains(ua, "jzpulseapp/") {
		return false
	}
	for _, token := range []string{"android", "iphone", "ipad", "mobile"} {
		if strings.Contains(ua, token) {
			return false
		}
	}
	return true
}

// oauthPickLoginURL 从 act=login 响应中选择跳转地址。
// 微信和支付宝在桌面网页且 qrcode 非空并通过 validOAuthRedirectURL 校验时使用
// qrcode（扫码页）；QQ、移动端、App WebView 以及 qrcode 缺失/非法时一律回退 url。
func oauthPickLoginURL(r *http.Request, provider string, resp map[string]any) string {
	urlStr := oauthMapStr(resp, "url")
	if (provider != "wx" && provider != "alipay") || !oauthClientUsesQRCode(r) {
		return urlStr
	}
	qrcode := oauthMapStr(resp, "qrcode")
	if qrcode != "" && validOAuthRedirectURL(qrcode) {
		return qrcode
	}
	return urlStr
}

// ---------- 签名 Cookie ----------

func oauthCookieMAC(purpose, payload string) string {
	mac := hmac.New(sha256.New, []byte(config.Cfg.Secret+"|clearlove-suyan|"+purpose))
	mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))
}

// oauthSeal 序列化并签名（HMAC-SHA256，密钥为 config.Cfg.Secret）。
func oauthSeal(purpose string, v any) string {
	if config.Cfg.Secret == "" {
		return ""
	}
	b, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	payload := base64.RawURLEncoding.EncodeToString(b)
	return payload + "." + oauthCookieMAC(purpose, payload)
}

// oauthOpen 校验签名并反序列化；任何篡改/过期由调用方继续检查。
func oauthOpen(purpose, raw string, out any) bool {
	if config.Cfg.Secret == "" || raw == "" {
		return false
	}
	i := strings.LastIndexByte(raw, '.')
	if i <= 0 || i >= len(raw)-1 {
		return false
	}
	payload, sig := raw[:i], raw[i+1:]
	if !hmac.Equal([]byte(oauthCookieMAC(purpose, payload)), []byte(sig)) {
		return false
	}
	b, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return false
	}
	return json.Unmarshal(b, out) == nil
}

// setOAuthCookie 写入 Path=/oauth 的 HttpOnly Cookie（HTTPS 时加 Secure）。
func setOAuthCookie(w http.ResponseWriter, r *http.Request, name, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: value, Path: "/oauth", MaxAge: maxAge,
		HttpOnly: true, Secure: util.IsHTTPS(r), SameSite: http.SameSiteLaxMode,
	})
}

func clearOAuthCookie(w http.ResponseWriter, r *http.Request, name string) {
	setOAuthCookie(w, r, name, "", -1)
}

func newOAuthState(provider, purpose string, uid int64, next string) (*oauthStatePayload, string) {
	next = safeNextPath(next)
	if len(next) > 1024 {
		next = "/"
	}
	st := &oauthStatePayload{
		State:    util.RandomHex(16),
		Provider: provider,
		Purpose:  purpose,
		Next:     next,
		UID:      uid,
		Exp:      time.Now().Add(oauthStateTTL).Unix(),
	}
	return st, oauthSeal("state", st)
}

// verifyOAuthState 校验签名、过期时间、state 与回调一致以及 type 一致。
func verifyOAuthState(sealed, state, provider string) (*oauthStatePayload, bool) {
	var p oauthStatePayload
	if !oauthOpen("state", sealed, &p) {
		return nil, false
	}
	if time.Now().Unix() >= p.Exp {
		return nil, false
	}
	if p.State == "" || subtle.ConstantTimeCompare([]byte(p.State), []byte(state)) != 1 {
		return nil, false
	}
	if !validOAuthProvider(p.Provider) || p.Provider != provider {
		return nil, false
	}
	if p.Purpose != oauthPurposeLogin && p.Purpose != oauthPurposeBind {
		return nil, false
	}
	if p.Purpose == oauthPurposeBind && p.UID <= 0 {
		return nil, false
	}
	return &p, true
}

func readOAuthPending(r *http.Request) (*oauthPendingPayload, bool) {
	c, err := r.Cookie(oauthPendingCookie)
	if err != nil || c.Value == "" {
		return nil, false
	}
	var p oauthPendingPayload
	if !oauthOpen("pending", c.Value, &p) {
		return nil, false
	}
	if time.Now().Unix() >= p.Exp {
		return nil, false
	}
	if !validOAuthProvider(p.Provider) || p.SocialUID == "" || len(p.SocialUID) > 128 {
		return nil, false
	}
	p.Next = safeNextPath(p.Next)
	if len(p.Next) > 1024 {
		p.Next = "/"
	}
	return &p, true
}

// ---------- 第三方 HTTP 调用 ----------

// oauthHTTPClient 不跟随重定向：避免第三方 3xx 把含 appkey 的 URL 转发到其他主机。
// 使用包级变量便于测试注入。
var oauthHTTPClient = &http.Client{
	Timeout: oauthHTTPTimeout,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

// oauthErrDetail 提取安全错误描述：*url.Error 自带完整 URL（可能含 appkey），必须剥离。
func oauthErrDetail(err error) string {
	if err == nil {
		return ""
	}
	var ue *url.Error
	if errors.As(err, &ue) {
		if ue.Timeout() {
			return "请求超时"
		}
		if ue.Err != nil {
			return ue.Err.Error()
		}
		return "网络请求失败"
	}
	return err.Error()
}

func oauthMapInt(m map[string]any, key string) int {
	v, ok := m[key]
	if !ok || v == nil {
		return -1
	}
	switch t := v.(type) {
	case json.Number:
		if n, err := t.Int64(); err == nil {
			return int(n)
		}
		if f, err := t.Float64(); err == nil {
			return int(f)
		}
	case float64:
		return int(t)
	case string:
		if n, err := strconv.Atoi(strings.TrimSpace(t)); err == nil {
			return n
		}
	}
	return -1
}

func oauthMapStr(m map[string]any, key string) string {
	v, ok := m[key]
	if !ok || v == nil {
		return ""
	}
	switch t := v.(type) {
	case string:
		return t
	case json.Number:
		return t.String()
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	}
	return ""
}

// oauthCall 调用 connect.php?act=<act>，返回解析后的 JSON。
// 返回的错误不包含请求 URL（URL 中含 appkey）。
func oauthCall(r *http.Request, base, act string, params url.Values) (map[string]any, error) {
	params.Set("act", act)
	endpoint := strings.TrimRight(base, "/") + "/connect.php?" + params.Encode()
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, errors.New("聚合登录请求构造失败")
	}
	resp, err := oauthHTTPClient.Do(req)
	if err != nil {
		return nil, errors.New(oauthErrDetail(err))
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("聚合登录服务异常")
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, errors.New("聚合登录响应读取失败")
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	var m map[string]any
	if err := dec.Decode(&m); err != nil {
		return nil, errors.New("聚合登录响应格式错误")
	}
	return m, nil
}

// 仅识别明确的通道配置错误，不向用户或日志转发第三方原始消息。
func oauthChannelUnconfigured(resp map[string]any) bool {
	return oauthMapInt(resp, "code") == -1 && strings.TrimSpace(oauthMapStr(resp, "msg")) == "当前登录方式未配置密钥"
}

func oauthAddressFailure(resp map[string]any, provider string, binding bool) string {
	name := oauthProviderName(provider)
	if oauthChannelUnconfigured(resp) {
		util.Log("warn", "聚合登录通道未配置密钥(%s), bind=%t", provider, binding)
		if binding {
			return name + "授权服务暂不可用，本次未绑定。请在服务恢复后重试。"
		}
		return name + "授权服务暂不可用，请先用用户名和密码登录。"
	}
	util.Log("warn", "聚合登录地址异常(%s), bind=%t, code=%d", provider, binding, oauthMapInt(resp, "code"))
	if binding {
		return "暂时无法获取" + name + "授权地址，本次未绑定，请稍后重试。"
	}
	return "暂时无法获取" + name + "登录地址，请稍后重试或使用账号密码登录。"
}

// oauthCallLogin 获取登录/绑定地址。聚合平台的 QQ 上游响应较慢且偶发返回
// code!=0，这里在失败或超时时做有限重试，避免用户一次点击就落到失败页。
func oauthCallLogin(r *http.Request, base string, params url.Values) (map[string]any, error) {
	var lastResp map[string]any
	var lastErr error
	for attempt := 1; attempt <= oauthLoginAttempts; attempt++ {
		resp, err := oauthCall(r, base, "login", params)
		if err == nil && (oauthMapInt(resp, "code") == 0 || oauthChannelUnconfigured(resp)) {
			return resp, nil
		}
		lastResp, lastErr = resp, err
		if attempt == oauthLoginAttempts {
			break
		}
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-time.After(oauthLoginRetryDelay):
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return lastResp, nil
}

// oauthAuthParams 构造第三方请求的公共参数（含 appkey，仅用于请求，禁止日志输出）。
func oauthAuthParams() url.Values {
	params := url.Values{}
	params.Set("appid", strings.TrimSpace(models.GetSetting("suyan_appid")))
	params.Set("appkey", strings.TrimSpace(models.GetSetting("suyan_appkey")))
	return params
}

// ---------- 用户信息清洗 ----------

// sanitizeOAuthText 去除控制字符并按字符（rune）截断，避免破坏 UTF-8。
func sanitizeOAuthText(s string, maxRunes int) string {
	s = strings.ToValidUTF8(s, "")
	s = strings.Map(func(r rune) rune {
		if r == '\n' || r == '\r' || r == '\t' {
			return ' '
		}
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, s)
	s = strings.TrimSpace(s)
	rs := []rune(s)
	if len(rs) > maxRunes {
		s = string(rs[:maxRunes])
	}
	return s
}

// sanitizeOAuthAvatar 仅接受 http/https 头像地址，截断到 255 字节。
func sanitizeOAuthAvatar(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 255 || strings.ContainsAny(raw, "\r\n\x00\t") {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Hostname() == "" || u.User != nil {
		return ""
	}
	return raw
}

// ---------- 登录入口 ----------

// OAuthLogin GET /oauth/login?type=<provider>&next=/path
func OAuthLogin(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	provider := strings.TrimSpace(r.URL.Query().Get("type"))
	if !validOAuthProvider(provider) {
		oauthLoginErr(w, r, "不支持的登录方式")
		return
	}
	if !oauthConfigured() {
		oauthLoginErr(w, r, "站点未配置聚合登录")
		return
	}
	base, err := oauthAPIBase()
	if err != nil {
		oauthLoginErr(w, r, "聚合登录配置无效，请联系管理员")
		return
	}
	callback, err := oauthCallbackURL()
	if err != nil {
		oauthLoginErr(w, r, "聚合登录回调地址未配置，请联系管理员")
		return
	}
	st, sealed := newOAuthState(provider, oauthPurposeLogin, 0, r.URL.Query().Get("next"))
	if sealed == "" {
		oauthLoginErr(w, r, "登录初始化失败，请稍后再试")
		return
	}
	setOAuthCookie(w, r, oauthStateCookie, sealed, int(oauthStateTTL/time.Second))

	params := oauthAuthParams()
	params.Set("type", provider)
	params.Set("redirect_uri", callback)
	params.Set("state", st.State)
	resp, err := oauthCallLogin(r, base, params)
	if err != nil {
		clearOAuthCookie(w, r, oauthStateCookie)
		util.Log("warn", "聚合登录获取地址失败(%s): %s", provider, oauthErrDetail(err))
		oauthLoginErr(w, r, "获取登录地址失败，请稍后再试")
		return
	}
	loginURL := oauthPickLoginURL(r, provider, resp)
	if oauthMapInt(resp, "code") != 0 || !validOAuthRedirectURL(loginURL) {
		clearOAuthCookie(w, r, oauthStateCookie)
		oauthLoginErr(w, r, oauthAddressFailure(resp, provider, false))
		return
	}
	http.Redirect(w, r, loginURL, http.StatusFound)
}

func oauthLoginErr(w http.ResponseWriter, r *http.Request, msg string) {
	q := url.Values{"err": {msg}}
	if next := safeNextPath(r.URL.Query().Get("next")); next != "/" {
		q.Set("next", next)
	}
	http.Redirect(w, r, "/login?"+q.Encode(), http.StatusFound)
}

// OAuthBind GET /oauth/bind?type=<provider>
// 已登录且邮箱已验证的用户发起第三方绑定。
func OAuthBind(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	u := CurrentUser(r)
	if u == nil {
		http.Redirect(w, r, "/login?err="+url.QueryEscape("请先登录")+"&next="+url.QueryEscape("/settings"), http.StatusFound)
		return
	}
	uidStr := strconv.FormatInt(u.ID, 10)
	backErr := func(msg string) {
		http.Redirect(w, r, "/u/"+uidStr+"?bind_err="+url.QueryEscape(msg)+"#account-bind", http.StatusFound)
	}
	provider := strings.TrimSpace(r.URL.Query().Get("type"))
	if !validOAuthProvider(provider) {
		backErr("不支持的绑定方式")
		return
	}
	if u.EmailVerified != 1 {
		backErr("请先在个人主页绑定并验证邮箱")
		return
	}
	if !oauthConfigured() {
		backErr("站点未配置聚合登录")
		return
	}
	base, err := oauthAPIBase()
	if err != nil {
		backErr("聚合登录配置无效，请联系管理员")
		return
	}
	callback, err := oauthCallbackURL()
	if err != nil {
		backErr("聚合登录回调地址未配置，请联系管理员")
		return
	}
	st, sealed := newOAuthState(provider, oauthPurposeBind, u.ID, "/u/"+uidStr)
	if sealed == "" {
		backErr("绑定初始化失败，请稍后再试")
		return
	}
	setOAuthCookie(w, r, oauthStateCookie, sealed, int(oauthStateTTL/time.Second))

	params := oauthAuthParams()
	params.Set("type", provider)
	params.Set("redirect_uri", callback)
	params.Set("state", st.State)
	resp, err := oauthCallLogin(r, base, params)
	if err != nil {
		clearOAuthCookie(w, r, oauthStateCookie)
		util.Log("warn", "聚合绑定获取地址失败(%s): %s", provider, oauthErrDetail(err))
		backErr("获取授权地址失败，请稍后再试")
		return
	}
	loginURL := oauthPickLoginURL(r, provider, resp)
	if oauthMapInt(resp, "code") != 0 || !validOAuthRedirectURL(loginURL) {
		clearOAuthCookie(w, r, oauthStateCookie)
		backErr(oauthAddressFailure(resp, provider, true))
		return
	}
	http.Redirect(w, r, loginURL, http.StatusFound)
}

// ---------- 回调 ----------

// OAuthCallback GET /oauth/callback：第三方授权完成后回调。
func OAuthCallback(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	q := r.URL.Query()
	provider := strings.TrimSpace(q.Get("type"))
	code := strings.TrimSpace(q.Get("code"))
	state := strings.TrimSpace(q.Get("state"))

	// 无论校验是否通过，state Cookie 一次性使用后立即清除。
	sealedState := ""
	if c, err := r.Cookie(oauthStateCookie); err == nil {
		sealedState = c.Value
	}
	clearOAuthCookie(w, r, oauthStateCookie)

	if !validOAuthProvider(provider) || code == "" || state == "" {
		oauthLoginErr(w, r, "授权参数不完整，请重新登录")
		return
	}
	st, ok := verifyOAuthState(sealedState, state, provider)
	if !ok {
		oauthLoginErr(w, r, "授权已过期或无效，请重新登录")
		return
	}
	oauthFail := func(msg string) {
		if st.Purpose == oauthPurposeBind && st.UID > 0 {
			http.Redirect(w, r, "/u/"+strconv.FormatInt(st.UID, 10)+"?err="+url.QueryEscape(msg)+"#account-bind", http.StatusFound)
			return
		}
		oauthLoginErr(w, r, msg)
	}
	if !oauthConfigured() {
		oauthFail("站点未配置聚合登录")
		return
	}
	base, err := oauthAPIBase()
	if err != nil {
		oauthFail("聚合登录配置无效，请联系管理员")
		return
	}
	params := oauthAuthParams()
	params.Set("type", provider)
	params.Set("code", code)
	resp, err := oauthCall(r, base, "callback", params)
	if err != nil {
		util.Log("warn", "聚合登录获取用户信息失败(%s): %s", provider, oauthErrDetail(err))
		oauthFail("获取第三方账号信息失败，请稍后再试")
		return
	}
	if oauthMapInt(resp, "code") != 0 || (oauthMapStr(resp, "type") != "" && oauthMapStr(resp, "type") != provider) {
		util.Log("warn", "聚合登录用户信息返回异常(%s): code=%d", provider, oauthMapInt(resp, "code"))
		oauthFail("获取第三方账号信息失败，请稍后再试")
		return
	}
	socialUID := sanitizeOAuthText(oauthMapStr(resp, "social_uid"), 128)
	if socialUID == "" {
		oauthFail("获取第三方账号标识失败，请稍后再试")
		return
	}
	nickname := sanitizeOAuthText(oauthMapStr(resp, "nickname"), 128)
	avatar := sanitizeOAuthAvatar(oauthMapStr(resp, "faceimg"))

	switch st.Purpose {
	case oauthPurposeBind:
		oauthCallbackBind(w, r, st, provider, socialUID, nickname, avatar)
	default:
		oauthCallbackLogin(w, r, st, provider, socialUID, nickname, avatar)
	}
}

func oauthCallbackLogin(w http.ResponseWriter, r *http.Request, st *oauthStatePayload, provider, socialUID, nickname, avatar string) {
	ident := models.GetOAuthIdentity(provider, socialUID)
	if ident == nil {
		if models.GetSetting("allow_register") != "1" {
			oauthLoginErr(w, r, "注册已关闭，请使用账号密码登录")
			return
		}
		pending := &oauthPendingPayload{
			Provider:  provider,
			SocialUID: socialUID,
			Nickname:  nickname,
			Avatar:    avatar,
			Next:      safeNextPath(st.Next),
			Exp:       time.Now().Add(oauthPendingTTL).Unix(),
		}
		sealed := oauthSeal("pending", pending)
		if sealed == "" {
			oauthLoginErr(w, r, "登录初始化失败，请稍后再试")
			return
		}
		setOAuthCookie(w, r, oauthPendingCookie, sealed, int(oauthPendingTTL/time.Second))
		http.Redirect(w, r, "/oauth/complete", http.StatusFound)
		return
	}
	u := models.GetUserByID(ident.UserID)
	if u == nil || u.Status != 1 {
		oauthLoginErr(w, r, "账号不存在或已被禁用")
		return
	}
	if !plugin.ApplyFilterBool("filter.auth.login", true, map[string]any{"user_id": u.ID, "username": u.Username}) {
		oauthLoginErr(w, r, "登录被站点插件拦截")
		return
	}
	models.AwardDailyLogin(u.ID)
	setSessionCookie(w, r, "clv_user", u.ID, util.SessionRoleUser, u.SessionVersion, 30*24*time.Hour)
	rotateCSRFCookie(w, r)
	plugin.Emit("user_login", map[string]any{"user_id": u.ID, "username": u.Username})
	http.Redirect(w, r, safeNextPath(st.Next), http.StatusFound)
}

// oauthCallbackBind 处理 purpose=bind 的回调：当前登录账号必须与发起时一致，
// 且重新校验 status==1 与 email_verified==1（服务端强制，不依赖前端隐藏按钮）。
func oauthCallbackBind(w http.ResponseWriter, r *http.Request, st *oauthStatePayload, provider, socialUID, nickname, avatar string) {
	uid := st.UID
	uidStr := strconv.FormatInt(uid, 10)
	back := func(ok, msg string) {
		if ok != "" {
			http.Redirect(w, r, "/u/"+uidStr+"?ok="+url.QueryEscape(ok)+"#account-bind", http.StatusFound)
			return
		}
		http.Redirect(w, r, "/u/"+uidStr+"?err="+url.QueryEscape(msg)+"#account-bind", http.StatusFound)
	}
	cur := CurrentUser(r)
	if cur == nil {
		http.Redirect(w, r, "/login?err="+url.QueryEscape("请先登录")+"&next="+url.QueryEscape("/u/"+uidStr), http.StatusFound)
		return
	}
	if cur.ID != uid {
		http.Redirect(w, r, "/u/"+strconv.FormatInt(cur.ID, 10)+"?err="+url.QueryEscape("登录账号与本次绑定请求不一致，请重新操作")+"#account-bind", http.StatusFound)
		return
	}
	u := models.GetUserByID(uid)
	if u == nil || u.Status != 1 {
		back("", "账号不可用")
		return
	}
	if u.EmailVerified != 1 {
		back("", "请先在个人主页绑定并验证邮箱")
		return
	}
	pname := oauthProviderName(provider)
	okKey := "bind-" + provider
	if mine := models.GetUserOAuthIdentity(uid, provider); mine != nil {
		if mine.SocialUID == socialUID {
			back(okKey, "")
			return
		}
		back("", "当前账号已绑定其他"+pname+"账号")
		return
	}
	if other := models.GetOAuthIdentity(provider, socialUID); other != nil {
		if other.UserID == uid {
			back(okKey, "")
			return
		}
		back("", "该"+pname+"已绑定其他账号")
		return
	}
	if err := models.CreateOAuthIdentity(uid, provider, socialUID, nickname, avatar); err != nil {
		// 并发绑定：按唯一约束回查归属，给出准确提示。
		if again := models.GetOAuthIdentity(provider, socialUID); again != nil {
			if again.UserID == uid {
				back(okKey, "")
			} else {
				back("", "该"+pname+"已绑定其他账号")
			}
			return
		}
		if models.GetUserOAuthIdentity(uid, provider) != nil {
			back("", "当前账号已绑定其他"+pname+"账号")
			return
		}
		util.Log("warn", "绑定聚合账号失败 uid=%d provider=%s: %v", uid, provider, err)
		back("", "绑定失败，请稍后再试")
		return
	}
	back(okKey, "")
}

// ---------- 首次 OAuth 注册（设置用户名和密码） ----------

func renderOAuthComplete(w http.ResponseWriter, r *http.Request, p *oauthPendingPayload, errMsg, username string) {
	noStore(w)
	data := map[string]any{
		"provider":     p.Provider,
		"providerName": oauthProviderName(p.Provider),
		"nickname":     p.Nickname,
		"err":          errMsg,
	}
	if username != "" {
		data["username"] = username
	}
	Render(w, r, "layout.html", "pg_oauth_complete", data)
}

// OAuthCompletePage GET /oauth/complete：首次 OAuth 登录填写用户名与密码。
func OAuthCompletePage(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	p, ok := readOAuthPending(r)
	if !ok {
		oauthLoginErr(w, r, "授权已过期，请重新登录")
		return
	}
	renderOAuthComplete(w, r, p, r.URL.Query().Get("err"), "")
}

// OAuthCompleteSubmit POST /oauth/complete：创建账号并绑定第三方身份后登录。
// 邮箱非必填：使用占位邮箱，email_verified=0，用户可在个人主页验证绑定真实邮箱。
func OAuthCompleteSubmit(w http.ResponseWriter, r *http.Request) {
	noStore(w)
	p, ok := readOAuthPending(r)
	if !ok {
		oauthLoginErr(w, r, "授权已过期，请重新登录")
		return
	}
	if models.GetSetting("allow_register") != "1" {
		oauthLoginErr(w, r, "注册已关闭，请使用账号密码登录")
		return
	}
	if !util.RateAllow("oauthregister:"+util.ClientIP(r), 5, time.Hour) {
		renderOAuthComplete(w, r, p, "注册过于频繁，请稍后再试", "")
		return
	}
	username := strings.TrimSpace(r.FormValue("username"))
	password := r.FormValue("password")
	confirm := r.FormValue("confirm")

	if !usernameRe.MatchString(username) {
		renderOAuthComplete(w, r, p, "用户名需为 3-20 位字母、数字、下划线或中文", username)
		return
	}
	if models.IsAdminNickname(username) {
		renderOAuthComplete(w, r, p, "该名称为管理员专享，请更换用户名", username)
		return
	}
	if models.QueryInt("SELECT COUNT(1) FROM users WHERE username=?", username) > 0 {
		renderOAuthComplete(w, r, p, "用户名已被占用", username)
		return
	}
	if msg := validNewPassword(password, confirm); msg != "" {
		renderOAuthComplete(w, r, p, msg, username)
		return
	}
	hash := util.HashPassword(password)
	if hash == "" {
		renderOAuthComplete(w, r, p, "密码处理失败，请更换密码后重试", username)
		return
	}
	pname := oauthProviderName(p.Provider)
	if models.GetOAuthIdentity(p.Provider, p.SocialUID) != nil {
		renderOAuthComplete(w, r, p, "该"+pname+"已绑定其他账号", username)
		return
	}
	email := models.OAuthPlaceholderEmail(p.Provider, p.SocialUID)
	if len(email) > 128 || !models.IsOAuthPlaceholderEmail(email) {
		renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		return
	}
	tx, err := database.DB.Begin()
	if err != nil {
		renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec(
		"INSERT INTO users(username,email,password,status,exp,exp_login_day,email_verified,created_at) VALUES(?,?,?,1,30,?,0,?)",
		username, email, hash, models.Today(), models.Now())
	if err != nil {
		_ = tx.Rollback()
		if models.QueryInt("SELECT COUNT(1) FROM users WHERE username=?", username) > 0 {
			renderOAuthComplete(w, r, p, "用户名已被占用", username)
		} else {
			util.Log("warn", "聚合注册创建用户失败: %v", err)
			renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		}
		return
	}
	uid, _ := res.LastInsertId()
	if uid <= 0 {
		_ = tx.Rollback()
		renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		return
	}
	if _, err := tx.Exec(
		"INSERT INTO oauth_identities(user_id,provider,social_uid,nickname,avatar,created_at) VALUES(?,?,?,?,?,?)",
		uid, models.SuyanProvider(p.Provider), p.SocialUID, p.Nickname, p.Avatar, models.Now()); err != nil {
		_ = tx.Rollback()
		if models.GetOAuthIdentity(p.Provider, p.SocialUID) != nil {
			renderOAuthComplete(w, r, p, "该"+pname+"已绑定其他账号", username)
		} else {
			util.Log("warn", "聚合注册绑定身份失败: %v", err)
			renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		}
		return
	}
	if err := tx.Commit(); err != nil {
		util.Log("warn", "聚合注册提交失败: %v", err)
		renderOAuthComplete(w, r, p, "注册失败，请稍后再试", username)
		return
	}
	clearOAuthCookie(w, r, oauthPendingCookie)
	setSessionCookie(w, r, "clv_user", uid, util.SessionRoleUser, 0, 30*24*time.Hour)
	rotateCSRFCookie(w, r)
	plugin.Emit("user_registered", map[string]any{"user_id": uid, "username": username})
	http.Redirect(w, r, safeNextPath(p.Next), http.StatusSeeOther)
}

// ---------- 个人主页账号数据 ----------

// oauthAccountInfo 组装个人设置页/本人主页的账号数据。
// 占位邮箱按空字符串展示；真实邮箱与验证/绑定状态仅提供给本人页面。
func oauthAccountInfo(u *models.User) map[string]any {
	email := ""
	verified := false
	providers := map[string]bool{}
	if u != nil {
		if !models.IsOAuthPlaceholderEmail(u.Email) {
			email = u.Email
		}
		verified = u.EmailVerified == 1
		providers = models.GetUserOAuthProviders(u.ID)
	}
	return map[string]any{
		"Email":         email,
		"EmailVerified": verified,
		"Methods":       oauthMethods, "Bound": providers,
		"OAuthEnabled":   oauthConfigured(),
		"SMTPConfigured": strings.TrimSpace(models.GetSetting("smtp_host")) != "",
	}
}

// profileNotice 将个人主页 query ok 映射为提示文案。
func profileNotice(ok string) string {
	switch ok {
	case "email":
		return "邮箱已验证并绑定成功"
	}
	if strings.HasPrefix(ok, "bind-") {
		if name := oauthProviderName(strings.TrimPrefix(ok, "bind-")); name != "" {
			return name + " 已绑定"
		}
	}
	return ""
}
