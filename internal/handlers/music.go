package handlers

import (
	"context"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

type musicTrack struct {
	ID            int64
	Title, Artist string
	Seconds       int
	Saved         bool
}

func MusicPage(w http.ResponseWriter, r *http.Request) {
	admin := r.URL.Path == "/admin/music"
	layout, page := "layout.html", "pg_music"
	var uid int64
	if admin {
		if requireAdmin(w, r, models.PermSetting) == nil {
			return
		}
		layout, page = "admin_layout.html", "pg_admin_music"
	} else if u := CurrentUser(r); u != nil {
		uid = u.ID
	}
	noStore(w)
	rows, err := database.DB.Query(`SELECT t.id,t.title,t.artist,t.seconds,s.user_id IS NOT NULL
 FROM music_tracks t LEFT JOIN music_saved s ON s.track_id=t.id AND s.user_id=? ORDER BY t.id DESC`, uid)
	if err != nil {
		fail(w, 500, "歌曲库暂不可用")
		return
	}
	defer rows.Close()
	tracks := make([]musicTrack, 0)
	for rows.Next() {
		var t musicTrack
		if rows.Scan(&t.ID, &t.Title, &t.Artist, &t.Seconds, &t.Saved) != nil {
			fail(w, 500, "读取歌曲失败")
			return
		}
		tracks = append(tracks, t)
	}
	if rows.Err() != nil {
		fail(w, 500, "读取歌曲失败")
		return
	}
	if r.URL.Path == "/music/queue" {
		okJSON(w, map[string]any{"tracks": tracks})
		return
	}
	Render(w, r, layout, page, map[string]any{"tracks": tracks})
}

func MusicSave(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, 401, "请先登录")
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		fail(w, 400, "歌曲编号无效")
		return
	}
	switch r.PathValue("action") {
	case "add":
		result, err := database.DB.Exec("INSERT INTO music_saved(user_id,track_id) SELECT ?,id FROM music_tracks WHERE id=?", u.ID, id)
		if err == nil {
			if n, _ := result.RowsAffected(); n == 0 {
				fail(w, 404, "歌曲不存在")
				return
			}
			okJSON(w, nil)
			return
		}
		var check int
		if database.DB.QueryRow("SELECT 1 FROM music_saved WHERE user_id=? AND track_id=?", u.ID, id).Scan(&check) != nil {
			fail(w, 409, "无法添加，请刷新歌曲库")
			return
		}
	case "remove":
		_, err = database.DB.Exec("DELETE FROM music_saved WHERE user_id=? AND track_id=?", u.ID, id)
		if err != nil {
			fail(w, 500, "移除失败")
			return
		}
	default:
		fail(w, 400, "操作无效")
		return
	}
	okJSON(w, nil)
}

func musicRoot() string { return filepath.Join(config.Cfg.DataDir, "music") }

func MusicAudio(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var name string
	if err != nil || database.DB.QueryRow("SELECT filename FROM music_tracks WHERE id=?", id).Scan(&name) != nil || filepath.Base(name) != name || filepath.Ext(name) != ".opus" {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(musicRoot(), name))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "audio/ogg; codecs=opus")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(w, r, name, info.ModTime(), f)
}

// Keep transcoding bounded on small servers. Only the encoded output is published.
var musicWorker = make(chan struct{}, 1)

func MusicUpload(w http.ResponseWriter, r *http.Request) {
	if requireAdmin(w, r, models.PermSetting) == nil {
		return
	}
	select {
	case musicWorker <- struct{}{}:
		defer func() { <-musicWorker }()
	default:
		fail(w, 429, "另一首歌正在转码，请稍后再试")
		return
	}
	const limit = 40 << 20
	r.Body = http.MaxBytesReader(w, r.Body, limit+(1<<20))
	if r.ParseMultipartForm(1<<20) != nil {
		fail(w, 400, "无法读取上传内容，单曲上限 40 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	src, h, err := r.FormFile("track")
	if err != nil {
		fail(w, 400, "请选择 MP3 文件")
		return
	}
	defer src.Close()
	title, artist := strings.TrimSpace(r.PostFormValue("title")), strings.TrimSpace(r.PostFormValue("artist"))
	if title == "" {
		title = strings.TrimSpace(strings.TrimSuffix(h.Filename, filepath.Ext(h.Filename)))
	}
	if !strings.EqualFold(filepath.Ext(h.Filename), ".mp3") || h.Size <= 0 || h.Size > limit || title == "" || utf8.RuneCountInString(title) > 120 || utf8.RuneCountInString(artist) > 80 {
		fail(w, 400, "请检查 MP3 文件、歌名和歌手，单曲上限 40 MB")
		return
	}
	if os.MkdirAll(musicRoot(), 0750) != nil {
		fail(w, 500, "无法创建音乐目录")
		return
	}
	tmp, err := os.CreateTemp(musicRoot(), "input-*.mp3")
	if err != nil {
		fail(w, 500, "无法创建临时文件")
		return
	}
	defer os.Remove(tmp.Name())
	_, err = io.Copy(tmp, src)
	if tmp.Close() != nil || err != nil {
		fail(w, 500, "写入音频失败")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	for _, bin := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(bin); err != nil {
			fail(w, 503, "服务器未安装 FFmpeg 或 FFprobe")
			return
		}
	}
	probe, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mp3", "-select_streams", "a:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", tmp.Name()).Output()
	if err != nil || strings.TrimSpace(string(probe)) != "mp3" {
		fail(w, 400, "无法识别 MP3 音轨")
		return
	}
	name := util.RandomHex(16) + ".opus"
	out := filepath.Join(musicRoot(), name)
	published := false
	defer func() {
		if !published {
			os.Remove(out)
		}
	}()
	cmd := exec.CommandContext(ctx, "ffmpeg", "-nostdin", "-v", "error", "-n", "-protocol_whitelist", "file", "-f", "mp3", "-i", tmp.Name(), "-map", "0:a:0", "-map_metadata", "-1", "-vn", "-t", "1202", "-ac", "2", "-c:a", "libopus", "-b:a", "96k", "-vbr", "on", "-f", "opus", out)
	if cmd.Run() != nil {
		fail(w, 422, "转码失败，请检查 MP3 或服务器的 libopus 支持")
		return
	}
	data, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out).Output()
	seconds, e := strconv.ParseFloat(strings.TrimSpace(string(data)), 64)
	if err != nil || e != nil || !(seconds >= 0.5 && seconds <= 1200.1) {
		fail(w, 422, "请上传时长在 0.5 秒到 20 分钟之间的歌曲")
		return
	}
	_, err = database.DB.Exec("INSERT INTO music_tracks(title,artist,seconds,filename) VALUES(?,?,?,?)", title, artist, int(seconds+0.5), name)
	if err != nil {
		fail(w, 500, "保存歌曲失败")
		return
	}
	published = true
	okJSON(w, nil)
}
