// 音乐歌单：核心表 music_playlists 存储，仅登录用户可读写，按用户隔离。
package handlers

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"clearlove/internal/models"
	"clearlove/internal/util"
)

const (
	musicPlaylistBodyLimit    = 1 << 20
	musicPlaylistSyncLimit    = 2 << 20
	musicPlaylistMaxIDLen     = 128
	musicPlaylistMaxNameRunes = 200
	musicPlaylistMaxSourceLen = 32
	musicPlaylistMaxTrackIDs  = 300
	musicPlaylistMaxTrackLen  = 64
	musicPlaylistMaxSyncItems = 200
)

// validMusicID 校验 [A-Za-z0-9_.:-]，同时排除空白、斜杠与控制字符。
func validMusicID(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
			c == '_' || c == '.' || c == ':' || c == '-' {
			continue
		}
		return false
	}
	return true
}

// validMusicSource 校验来源 [a-z0-9_-]（空串合法）。
func validMusicSource(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' {
			continue
		}
		return false
	}
	return true
}

// normalizeMusicPlaylist 校验并规范化歌单输入；返回非空错误文案表示校验失败。
func normalizeMusicPlaylist(p models.MusicPlaylist) (models.MusicPlaylist, string) {
	id := strings.TrimSpace(p.PlaylistID)
	if id == "" || len(id) > musicPlaylistMaxIDLen || !validMusicID(id) {
		return p, "歌单 ID 不合法"
	}
	p.PlaylistID = id

	name := strings.TrimSpace(util.StripHTML(p.Name))
	if name == "" {
		name = "未命名歌单"
	}
	if len([]rune(name)) > musicPlaylistMaxNameRunes {
		return p, "歌单名称最多 200 个字"
	}
	p.Name = name

	source := strings.ToLower(strings.TrimSpace(p.Source))
	if len(source) > musicPlaylistMaxSourceLen || !validMusicSource(source) {
		return p, "歌单来源不合法"
	}
	p.Source = source

	if len(p.TrackIDs) > musicPlaylistMaxTrackIDs {
		return p, "歌单曲目最多 300 首"
	}
	tracks := make([]string, 0, len(p.TrackIDs))
	seen := make(map[string]struct{}, len(p.TrackIDs))
	for _, raw := range p.TrackIDs {
		tid := strings.TrimSpace(raw)
		if tid == "" || len(tid) > musicPlaylistMaxTrackLen || !validMusicID(tid) {
			return p, "曲目 ID 不合法"
		}
		if _, dup := seen[tid]; dup {
			continue
		}
		seen[tid] = struct{}{}
		tracks = append(tracks, tid)
	}
	p.TrackIDs = tracks
	p.UpdatedAt = ""
	return p, ""
}

// MusicPlaylistsGet GET /api/v1/music/playlists — 返回当前登录用户的全部歌单。
func MusicPlaylistsGet(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	list, err := models.ListMusicPlaylists(u.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "读取歌单失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"playlists": list})
}

// MusicPlaylistUpsert POST /api/v1/music/playlists — 单条创建或更新。
func MusicPlaylistUpsert(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	var in models.MusicPlaylist
	if err := json.NewDecoder(io.LimitReader(r.Body, musicPlaylistBodyLimit)).Decode(&in); err != nil {
		fail(w, http.StatusBadRequest, "参数格式错误")
		return
	}
	p, msg := normalizeMusicPlaylist(in)
	if msg != "" {
		fail(w, http.StatusBadRequest, msg)
		return
	}
	saved, err := models.UpsertMusicPlaylist(u.ID, p)
	if err != nil {
		fail(w, http.StatusInternalServerError, "保存歌单失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"playlist": saved})
}

// MusicPlaylistSync POST /api/v1/music/playlists/sync — 整库替换当前用户歌单。
func MusicPlaylistSync(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	var req struct {
		Playlists *[]models.MusicPlaylist `json:"playlists"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, musicPlaylistSyncLimit)).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, "参数格式错误")
		return
	}
	if req.Playlists == nil {
		fail(w, http.StatusBadRequest, "缺少 playlists 字段")
		return
	}
	rawList := *req.Playlists
	if len(rawList) > musicPlaylistMaxSyncItems {
		fail(w, http.StatusBadRequest, "歌单数量最多 200 个")
		return
	}
	normalized := make([]models.MusicPlaylist, 0, len(rawList))
	index := make(map[string]int, len(rawList))
	for _, in := range rawList {
		p, msg := normalizeMusicPlaylist(in)
		if msg != "" {
			fail(w, http.StatusBadRequest, msg)
			return
		}
		// 同一 playlist_id 去重：后者覆盖内容，保留首次出现的位置。
		if i, ok := index[p.PlaylistID]; ok {
			normalized[i] = p
			continue
		}
		index[p.PlaylistID] = len(normalized)
		normalized = append(normalized, p)
	}
	n, err := models.SyncMusicPlaylists(u.ID, normalized)
	if err != nil {
		fail(w, http.StatusInternalServerError, "同步歌单失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"count": n})
}

// MusicPlaylistDelete DELETE /api/v1/music/playlists/{id} — 删除本人指定歌单（幂等）。
func MusicPlaylistDelete(w http.ResponseWriter, r *http.Request) {
	u := CurrentUser(r)
	if u == nil {
		fail(w, http.StatusUnauthorized, "请先登录")
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" || len(id) > musicPlaylistMaxIDLen || !validMusicID(id) {
		fail(w, http.StatusBadRequest, "歌单 ID 不合法")
		return
	}
	ok, err := models.DeleteMusicPlaylist(u.ID, id)
	if err != nil {
		fail(w, http.StatusInternalServerError, "删除歌单失败，请稍后重试")
		return
	}
	okJSON(w, map[string]any{"deleted": ok})
}
