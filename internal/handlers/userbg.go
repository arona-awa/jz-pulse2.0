// 用户个人背景图：仅登录用户可设置，且只对自己可见。
//
// 图片保存在 data/userbg/<uid>-<版本号>.webp，不进入公开的 uploads 目录；
// 页面通过带登录校验的 GET /api/v1/me/background 读取，未登录或换账号
// 都拿不到别人的背景，因此不会与他人共享。
package handlers

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"clearlove/internal/config"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

// userBgDir 个人背景私有目录（不在 uploads 静态目录内）。
func userBgDir() string {
	return filepath.Join(config.Cfg.DataDir, "userbg")
}

// userBgPath 单个用户指定版本背景的文件路径；uid/版本号均为数字，避免路径注入。
func userBgPath(uid int64, version string) string {
	name := strconv.FormatInt(uid, 10)
	if version != "" {
		name += "-" + version
	}
	return filepath.Join(userBgDir(), name+".webp")
}

// UserBackgroundGet 输出当前登录用户自己的背景图（GET /api/v1/me/background）。
func UserBackgroundGet(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	p := models.GetPrefs(u.ID)
	if p.Bg == "" {
		fail(w, http.StatusNotFound, "未设置个人背景")
		return
	}
	data, err := os.ReadFile(userBgPath(u.ID, p.Bg))
	if err != nil || len(data) == 0 {
		fail(w, http.StatusNotFound, "背景不存在")
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	// 版本号变化才会换 URL，可长期缓存；private 防止 CDN/代理缓存到其他人。
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = w.Write(data)
}

// UserBackgroundUpload 上传/更换个人背景（POST /api/v1/me/background，字段 bg）。
func UserBackgroundUpload(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录后再设置背景")
		return
	}
	if !util.RateAllow("userbg:"+int64ToStr(u.ID), 10, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "操作过于频繁，请稍后再试")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 12<<20)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		fail(w, http.StatusBadRequest, "图片过大或表单无效")
		return
	}
	f, fh, err := r.FormFile("bg")
	if err != nil {
		fail(w, http.StatusBadRequest, "请选择要上传的背景图片")
		return
	}
	defer f.Close()
	if fh.Size > util.MaxImageSize {
		fail(w, http.StatusBadRequest, "背景图片不能超过 10MB")
		return
	}
	if !util.AllowUploadBytes("up-user:"+int64ToStr(u.ID), fh.Size, util.MaxDailyUserUpload) {
		fail(w, http.StatusTooManyRequests, "今日上传额度已用完，请明天再试")
		return
	}
	data, err := io.ReadAll(io.LimitReader(f, util.MaxImageSize+1))
	if err != nil {
		fail(w, http.StatusBadRequest, "读取图片失败")
		return
	}
	if int64(len(data)) > util.MaxImageSize {
		fail(w, http.StatusBadRequest, "背景图片不能超过 10MB")
		return
	}
	webp, err := util.ImageToWebP(data)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(webp) > 4<<20 {
		fail(w, http.StatusBadRequest, "背景图片压缩后仍然过大，请换一张")
		return
	}

	if err := os.MkdirAll(userBgDir(), 0o700); err != nil {
		fail(w, http.StatusInternalServerError, "保存背景失败，请稍后重试")
		return
	}
	version := strconv.FormatInt(time.Now().UnixNano(), 10)
	path := userBgPath(u.ID, version)
	tmp, err := os.CreateTemp(userBgDir(), ".bg-*.tmp")
	if err != nil {
		fail(w, http.StatusInternalServerError, "保存背景失败，请稍后重试")
		return
	}
	tmpName := tmp.Name()
	if _, err = tmp.Write(webp); err == nil {
		err = tmp.Chmod(0o600)
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(tmpName, path)
	}
	if err != nil {
		_ = os.Remove(tmpName)
		_ = os.Remove(path)
		fail(w, http.StatusInternalServerError, "保存背景失败，请稍后重试")
		return
	}

	prev := models.GetPrefs(u.ID)
	oldVersion := prev.Bg
	prev.Bg = version
	if err := models.SavePrefs(u.ID, prev); err != nil {
		_ = os.Remove(path)
		fail(w, http.StatusInternalServerError, "保存背景失败，请稍后重试")
		return
	}
	// 保存成功后再删旧版本文件，失败时旧背景仍然可用。
	if oldVersion != "" && oldVersion != version {
		_ = os.Remove(userBgPath(u.ID, oldVersion))
	}
	util.Log("info", "用户 %s(#%d) 更新个人背景", u.Username, u.ID)
	okJSON(w, map[string]any{
		"bg":  version,
		"url": "/api/v1/me/background?v=" + version,
	})
}

// UserBackgroundDelete 清除个人背景，回退到站点背景（POST /api/v1/me/background/delete）。
func UserBackgroundDelete(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	p := models.GetPrefs(u.ID)
	if p.Bg != "" {
		_ = os.Remove(userBgPath(u.ID, p.Bg))
	}
	p.Bg = ""
	if err := models.SavePrefs(u.ID, p); err != nil {
		fail(w, http.StatusInternalServerError, "操作失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"bg": ""})
}
