package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"clearlove/internal/config"
	"clearlove/internal/database"
	"clearlove/internal/models"
	"clearlove/internal/util"
)

func setupMusicTest(t *testing.T) {
	t.Helper()
	root := t.TempDir()
	oldCfg := config.Cfg
	oldDriver := database.Driver
	config.Cfg = config.Config{
		DataDir: root, UploadDir: filepath.Join(root, "uploads"),
		DBType: "sqlite", SQLitePath: filepath.Join(root, "music.db"),
		Installed: true, Secret: "music-handler-test-secret-0123456789",
	}
	if err := database.Connect(); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		config.Cfg = oldCfg
		database.Driver = oldDriver
		if database.DB != nil {
			_ = database.DB.Close()
			database.DB = nil
		}
	})
}

func musicTestMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/music/playlists", MusicPlaylistsGet)
	mux.HandleFunc("POST /api/v1/music/playlists", MusicPlaylistUpsert)
	mux.HandleFunc("POST /api/v1/music/playlists/sync", MusicPlaylistSync)
	mux.HandleFunc("DELETE /api/v1/music/playlists/{id}", MusicPlaylistDelete)
	return mux
}

func createMusicUser(t *testing.T, name string) (int64, string) {
	t.Helper()
	res, err := database.DB.Exec(
		"INSERT INTO users(username,email,password,status,email_verified,created_at) VALUES(?,?,?,1,1,?)",
		name, name+"@example.com", "x", models.Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, err := res.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	return uid, util.SignSessionRoleVersion(uid, util.SessionRoleUser, 0, time.Hour)
}

func doMusicJSON(t *testing.T, mux http.Handler, method, path, body, sess string) *httptest.ResponseRecorder {
	t.Helper()
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, path, rd)
	if body != "" {
		req.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	if sess != "" {
		req.AddCookie(&http.Cookie{Name: "clv_user", Value: sess})
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, req)
	return w
}

func decodeMusicMap(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("响应不是合法 JSON: %v; body=%s", err, w.Body.String())
	}
	return out
}

func musicUpsert(t *testing.T, mux http.Handler, sess string, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	return doMusicJSON(t, mux, http.MethodPost, "/api/v1/music/playlists", string(b), sess)
}

func musicSync(t *testing.T, mux http.Handler, sess string, playlists []map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	b, err := json.Marshal(map[string]any{"playlists": playlists})
	if err != nil {
		t.Fatal(err)
	}
	return doMusicJSON(t, mux, http.MethodPost, "/api/v1/music/playlists/sync", string(b), sess)
}

func musicListRaw(t *testing.T, mux http.Handler, sess string) ([]models.MusicPlaylist, map[string]any) {
	t.Helper()
	w := doMusicJSON(t, mux, http.MethodGet, "/api/v1/music/playlists", "", sess)
	if w.Code != http.StatusOK {
		t.Fatalf("GET 歌单应返回 200，实际 %d: %s", w.Code, w.Body.String())
	}
	var resp struct {
		OK        bool                   `json:"ok"`
		Playlists []models.MusicPlaylist `json:"playlists"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("解析歌单列表失败: %v; body=%s", err, w.Body.String())
	}
	if !resp.OK {
		t.Fatalf("GET 歌单 ok 应为 true: %s", w.Body.String())
	}
	var raw map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
		t.Fatalf("解析原始响应失败: %v", err)
	}
	arr, ok := raw["playlists"].([]any)
	if !ok {
		t.Fatalf("playlists 必须是 JSON 数组（不能为 null）: %s", w.Body.String())
	}
	if len(arr) != len(resp.Playlists) {
		t.Fatalf("playlists 数量不一致: raw=%d typed=%d", len(arr), len(resp.Playlists))
	}
	return resp.Playlists, raw
}

func savedPlaylistFromResp(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("写入应返回 200，实际 %d: %s", w.Code, w.Body.String())
	}
	out := decodeMusicMap(t, w)
	if ok, _ := out["ok"].(bool); !ok {
		t.Fatalf("写入响应 ok 应为 true: %s", w.Body.String())
	}
	p, ok := out["playlist"].(map[string]any)
	if !ok {
		t.Fatalf("写入响应缺少 playlist 对象: %s", w.Body.String())
	}
	return p
}

func countFromSyncResp(t *testing.T, w *httptest.ResponseRecorder) int {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("sync 应返回 200，实际 %d: %s", w.Code, w.Body.String())
	}
	out := decodeMusicMap(t, w)
	if ok, _ := out["ok"].(bool); !ok {
		t.Fatalf("sync 响应 ok 应为 true: %s", w.Body.String())
	}
	v, ok := out["count"].(float64)
	if !ok {
		t.Fatalf("sync 响应缺少整数 count: %s", w.Body.String())
	}
	return int(v)
}

func musicStr(t *testing.T, m map[string]any, key string) string {
	t.Helper()
	v, ok := m[key].(string)
	if !ok {
		t.Fatalf("字段 %s 应为字符串: %#v", key, m[key])
	}
	return v
}

func musicTracks(t *testing.T, m map[string]any) []string {
	t.Helper()
	arr, ok := m["track_ids"].([]any)
	if !ok {
		t.Fatalf("track_ids 应为 JSON 数组: %#v", m["track_ids"])
	}
	out := make([]string, 0, len(arr))
	for _, v := range arr {
		s, ok := v.(string)
		if !ok {
			t.Fatalf("track_ids 元素应为字符串: %#v", v)
		}
		out = append(out, s)
	}
	return out
}

func sameStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func musicRowCount(t *testing.T, uid int64) int {
	t.Helper()
	var n int
	if err := database.DB.QueryRow("SELECT COUNT(1) FROM music_playlists WHERE user_id=?", uid).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestMusicPlaylistsTableMigrated(t *testing.T) {
	setupMusicTest(t)

	rows, err := database.DB.Query("PRAGMA table_info(music_playlists)")
	if err != nil {
		t.Fatalf("PRAGMA table_info 失败: %v", err)
	}
	cols := map[string]map[string]any{}
	order := []string{}
	for rows.Next() {
		vals := make([]any, 6)
		ptrs := make([]any, 6)
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			t.Fatal(err)
		}
		name := fmt.Sprint(vals[1])
		cols[name] = map[string]any{
			"type": fmt.Sprint(vals[2]), "notnull": fmt.Sprint(vals[3]),
			"dflt": vals[4], "pk": fmt.Sprint(vals[5]),
		}
		order = append(order, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	_ = rows.Close()

	wantCols := []string{"id", "user_id", "playlist_id", "name", "source", "edited", "track_ids", "updated_at"}
	if !sameStrings(order, wantCols) {
		t.Fatalf("music_playlists 列不齐全: got=%v want=%v", order, wantCols)
	}
	if cols["id"]["pk"] != "1" {
		t.Fatalf("id 应为自增主键: %#v", cols["id"])
	}
	for _, c := range []string{"user_id", "playlist_id", "updated_at"} {
		if cols[c]["notnull"] != "1" {
			t.Fatalf("%s 应为 NOT NULL: %#v", c, cols[c])
		}
	}
	typ := strings.ToUpper(fmt.Sprint(cols["track_ids"]["type"]))
	if !strings.Contains(typ, "TEXT") {
		t.Fatalf("track_ids 应为 TEXT 类型，实际 %q", typ)
	}

	// 确认查询索引与 (user_id, playlist_id) 唯一约束存在
	idxRows, err := database.DB.Query("PRAGMA index_list(music_playlists)")
	if err != nil {
		t.Fatalf("PRAGMA index_list 失败: %v", err)
	}
	type indexInfo struct {
		name   string
		unique bool
		cols   []string
	}
	indexes := []indexInfo{}
	for idxRows.Next() {
		vals := make([]any, 5)
		ptrs := make([]any, 5)
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := idxRows.Scan(ptrs...); err != nil {
			t.Fatal(err)
		}
		ii := indexInfo{name: fmt.Sprint(vals[1]), unique: fmt.Sprint(vals[2]) == "1"}
		infoRows, err := database.DB.Query("PRAGMA index_info('" + strings.ReplaceAll(ii.name, "'", "''") + "')")
		if err != nil {
			t.Fatal(err)
		}
		for infoRows.Next() {
			iv := make([]any, 3)
			ip := make([]any, 3)
			for i := range iv {
				ip[i] = &iv[i]
			}
			if err := infoRows.Scan(ip...); err != nil {
				t.Fatal(err)
			}
			ii.cols = append(ii.cols, fmt.Sprint(iv[2]))
		}
		if err := infoRows.Err(); err != nil {
			t.Fatal(err)
		}
		_ = infoRows.Close()
		indexes = append(indexes, ii)
	}
	if err := idxRows.Err(); err != nil {
		t.Fatal(err)
	}
	_ = idxRows.Close()

	hasUserIdx, hasUniquePair := false, false
	for _, ix := range indexes {
		if ix.name == "idx_music_playlists_user" && sameStrings(ix.cols, []string{"user_id"}) {
			hasUserIdx = true
		}
		if ix.unique && sameStrings(ix.cols, []string{"user_id", "playlist_id"}) {
			hasUniquePair = true
		}
	}
	if !hasUserIdx {
		t.Fatalf("缺少索引 idx_music_playlists_user(user_id): %+v", indexes)
	}
	if !hasUniquePair {
		t.Fatalf("缺少 (user_id, playlist_id) 唯一约束: %+v", indexes)
	}

	// 重复迁移应幂等
	if err := database.Migrate(); err != nil {
		t.Fatalf("重复 Migrate 失败: %v", err)
	}
}

func TestMusicEndpointsRequireLogin(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	uid, sess := createMusicUser(t, "auth-user")

	if w := musicUpsert(t, mux, sess, map[string]any{"playlist_id": "secret", "name": "A 的歌单", "track_ids": []string{"t1"}}); w.Code != http.StatusOK {
		t.Fatalf("准备数据失败: %d %s", w.Code, w.Body.String())
	}

	cases := []struct {
		name, method, path, body string
	}{
		{"GET", http.MethodGet, "/api/v1/music/playlists", ""},
		{"POST", http.MethodPost, "/api/v1/music/playlists", `{"playlist_id":"intruder"}`},
		{"SYNC", http.MethodPost, "/api/v1/music/playlists/sync", `{"playlists":[]}`},
		{"DELETE", http.MethodDelete, "/api/v1/music/playlists/secret", ""},
	}
	for _, tc := range cases {
		for _, sessVal := range []string{"", "forged-session"} {
			w := doMusicJSON(t, mux, tc.method, tc.path, tc.body, sessVal)
			if w.Code != http.StatusUnauthorized {
				t.Fatalf("%s（session=%q）应返回 401，实际 %d: %s", tc.name, sessVal, w.Code, w.Body.String())
			}
			out := decodeMusicMap(t, w)
			if out["ok"] != false || out["msg"] != "请先登录" {
				t.Fatalf("%s 未登录响应不符: %s", tc.name, w.Body.String())
			}
		}
	}

	// 未登录请求没有读写任何用户数据
	if n := musicRowCount(t, uid); n != 1 {
		t.Fatalf("未登录请求后行数应仍为 1，实际 %d", n)
	}
	list, _ := musicListRaw(t, mux, sess)
	if len(list) != 1 || list[0].PlaylistID != "secret" {
		t.Fatalf("A 的歌单被未登录请求改动: %+v", list)
	}
}

func TestMusicPlaylistUpsertUpdateList(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	uid, sess := createMusicUser(t, "music-a")

	// 单条创建：trim、StripHTML、来源小写、曲目去重
	w := musicUpsert(t, mux, sess, map[string]any{
		"playlist_id": " pl-1 ",
		"name":        "<b>我的歌单</b> ",
		"source":      " Meting ",
		"edited":      true,
		"track_ids":   []string{" t1 ", "t2", "t1"},
	})
	p := savedPlaylistFromResp(t, w)
	if got := musicStr(t, p, "playlist_id"); got != "pl-1" {
		t.Fatalf("playlist_id 未 trim: %q", got)
	}
	if got := musicStr(t, p, "name"); got != "我的歌单" {
		t.Fatalf("name 未按约定规范化: %q", got)
	}
	if got := musicStr(t, p, "source"); got != "meting" {
		t.Fatalf("source 应转小写: %q", got)
	}
	if edited, ok := p["edited"].(bool); !ok || !edited {
		t.Fatalf("edited 应为 bool true: %#v", p["edited"])
	}
	if tracks := musicTracks(t, p); !sameStrings(tracks, []string{"t1", "t2"}) {
		t.Fatalf("track_ids 应 trim 并去重: %v", tracks)
	}
	if got := musicStr(t, p, "updated_at"); got == "" {
		t.Fatal("updated_at 不应为空")
	}
	if n := musicRowCount(t, uid); n != 1 {
		t.Fatalf("创建后应 1 行，实际 %d", n)
	}

	// 同 playlist_id 再 upsert：只保留一行，字段更新
	w = musicUpsert(t, mux, sess, map[string]any{
		"playlist_id": "pl-1",
		"name":        "更新后的歌单",
		"source":      "local",
		"edited":      false,
		"track_ids":   []string{"t3", "t4"},
	})
	p2 := savedPlaylistFromResp(t, w)
	if got := musicStr(t, p2, "name"); got != "更新后的歌单" {
		t.Fatalf("upsert 未更新 name: %q", got)
	}
	if got := musicStr(t, p2, "source"); got != "local" {
		t.Fatalf("upsert 未更新 source: %q", got)
	}
	if edited, ok := p2["edited"].(bool); !ok || edited {
		t.Fatalf("edited 应更新为 bool false: %#v", p2["edited"])
	}
	if tracks := musicTracks(t, p2); !sameStrings(tracks, []string{"t3", "t4"}) {
		t.Fatalf("upsert 未更新 track_ids: %v", tracks)
	}
	if got := musicStr(t, p2, "updated_at"); got == "" {
		t.Fatal("updated_at 不应为空")
	}
	if n := musicRowCount(t, uid); n != 1 {
		t.Fatalf("同 playlist_id upsert 不应新增行，实际 %d", n)
	}

	// 默认值：空 name → 未命名歌单；缺省 track_ids → []
	w = musicUpsert(t, mux, sess, map[string]any{"playlist_id": "pl-empty"})
	p3 := savedPlaylistFromResp(t, w)
	if got := musicStr(t, p3, "name"); got != "未命名歌单" {
		t.Fatalf("空 name 应回退默认值: %q", got)
	}
	if tracks := musicTracks(t, p3); len(tracks) != 0 {
		t.Fatalf("缺省 track_ids 应为 []: %v", tracks)
	}
	if edited, ok := p3["edited"].(bool); !ok || edited {
		t.Fatalf("缺省 edited 应为 bool false: %#v", p3["edited"])
	}
	if got := musicStr(t, p3, "source"); got != "" {
		t.Fatalf("缺省 source 应为空: %q", got)
	}
	if got := musicStr(t, p3, "updated_at"); got == "" {
		t.Fatal("updated_at 不应为空")
	}

	// GET：按插入顺序（id ASC）返回，JSON 类型契约正确
	list, raw := musicListRaw(t, mux, sess)
	if len(list) != 2 || list[0].PlaylistID != "pl-1" || list[1].PlaylistID != "pl-empty" {
		t.Fatalf("GET 顺序应按插入顺序: %+v", list)
	}
	if list[0].Name != "更新后的歌单" || list[0].Edited || list[0].Source != "local" ||
		!sameStrings(list[0].TrackIDs, []string{"t3", "t4"}) || list[0].UpdatedAt == "" {
		t.Fatalf("GET 第一条内容不符: %+v", list[0])
	}
	rawList, _ := raw["playlists"].([]any)
	first, _ := rawList[0].(map[string]any)
	if edited, ok := first["edited"].(bool); !ok || edited {
		t.Fatalf("GET JSON edited 应为 bool false: %#v", first["edited"])
	}
	if _, ok := first["track_ids"].([]any); !ok {
		t.Fatalf("GET JSON track_ids 应为数组: %#v", first["track_ids"])
	}
	if _, ok := first["updated_at"].(string); !ok {
		t.Fatalf("GET JSON updated_at 应为字符串: %#v", first["updated_at"])
	}
	second, _ := rawList[1].(map[string]any)
	if tracks, ok := second["track_ids"].([]any); !ok || len(tracks) != 0 {
		t.Fatalf("GET JSON 空曲目应为 []，实际 %#v", second["track_ids"])
	}
}

func TestMusicPlaylistUserIsolation(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	uidA, sessA := createMusicUser(t, "isolation-a")
	_, sessB := createMusicUser(t, "isolation-b")

	if w := musicUpsert(t, mux, sessA, map[string]any{
		"playlist_id": "shared", "name": "A 的歌单", "track_ids": []string{"a1"},
	}); w.Code != http.StatusOK {
		t.Fatalf("A 创建歌单失败: %d %s", w.Code, w.Body.String())
	}

	// B 的列表为空（JSON 必须是 []，不能是 null）
	listB, rawB := musicListRaw(t, mux, sessB)
	if len(listB) != 0 {
		t.Fatalf("B 不应看到 A 的歌单: %+v", listB)
	}
	if arr, ok := rawB["playlists"].([]any); !ok || len(arr) != 0 {
		t.Fatalf("B 的 playlists 应为空数组: %s", rawB)
	}

	// B 删除 A 的 playlist_id 不生效
	w := doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/shared", "", sessB)
	if w.Code != http.StatusOK {
		t.Fatalf("B 删除应返回 200（幂等）：%d %s", w.Code, w.Body.String())
	}
	out := decodeMusicMap(t, w)
	if deleted, ok := out["deleted"].(bool); !ok || deleted {
		t.Fatalf("B 删除 A 的歌单应返回 deleted=false: %s", w.Body.String())
	}
	if n := musicRowCount(t, uidA); n != 1 {
		t.Fatalf("A 的歌单行不应被 B 删除，实际 %d", n)
	}
	listA, _ := musicListRaw(t, mux, sessA)
	if len(listA) != 1 || listA[0].Name != "A 的歌单" {
		t.Fatalf("A 的歌单被 B 删除影响: %+v", listA)
	}

	// 不同用户可使用相同的 playlist_id，互不覆盖
	if w := musicUpsert(t, mux, sessB, map[string]any{
		"playlist_id": "shared", "name": "B 的歌单", "track_ids": []string{"b1"},
	}); w.Code != http.StatusOK {
		t.Fatalf("B 创建同 ID 歌单失败: %d %s", w.Code, w.Body.String())
	}
	listA, _ = musicListRaw(t, mux, sessA)
	listB, _ = musicListRaw(t, mux, sessB)
	if len(listA) != 1 || listA[0].Name != "A 的歌单" || !sameStrings(listA[0].TrackIDs, []string{"a1"}) {
		t.Fatalf("A 的歌单被 B 覆盖: %+v", listA)
	}
	if len(listB) != 1 || listB[0].Name != "B 的歌单" || !sameStrings(listB[0].TrackIDs, []string{"b1"}) {
		t.Fatalf("B 的歌单内容不符: %+v", listB)
	}

	// B 删除自己的歌单不影响 A
	w = doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/shared", "", sessB)
	out = decodeMusicMap(t, w)
	if deleted, ok := out["deleted"].(bool); !ok || !deleted {
		t.Fatalf("B 删除自己的歌单应 deleted=true: %s", w.Body.String())
	}
	listA, _ = musicListRaw(t, mux, sessA)
	if len(listA) != 1 || listA[0].Name != "A 的歌单" {
		t.Fatalf("B 删除自己的歌单不应影响 A: %+v", listA)
	}
}

func TestMusicPlaylistSyncReplacesAndDedupes(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	uidA, sessA := createMusicUser(t, "sync-a")
	_, sessB := createMusicUser(t, "sync-b")

	// B 的数据不应被 A 的整库同步影响
	if w := musicUpsert(t, mux, sessB, map[string]any{
		"playlist_id": "b-keep", "name": "B 的歌单",
	}); w.Code != http.StatusOK {
		t.Fatalf("B 创建歌单失败: %d %s", w.Code, w.Body.String())
	}

	// 第一次整库同步 [p1, p2]
	w := musicSync(t, mux, sessA, []map[string]any{
		{"playlist_id": "p1", "name": "歌单一", "source": "meting", "track_ids": []string{"t1"}},
		{"playlist_id": "p2", "name": "歌单二", "source": "local", "edited": true, "track_ids": []string{"t2", "t3"}},
	})
	if got := countFromSyncResp(t, w); got != 2 {
		t.Fatalf("首次 sync count 应为 2，实际 %d", got)
	}

	// 额外单条写入，随后整库同步应将其一并替换
	if w := musicUpsert(t, mux, sessA, map[string]any{
		"playlist_id": "extra", "name": "将被替换",
	}); w.Code != http.StatusOK {
		t.Fatalf("extra 写入失败: %d %s", w.Code, w.Body.String())
	}

	// 第二次整库同步 [p2 更新, p3] → 只剩 p2、p3 且顺序正确
	w = musicSync(t, mux, sessA, []map[string]any{
		{"playlist_id": "p2", "name": "歌单二（更新）", "source": "local", "edited": false, "track_ids": []string{"t9"}},
		{"playlist_id": "p3", "name": "歌单三", "source": "meting", "track_ids": []string{"t4"}},
	})
	if got := countFromSyncResp(t, w); got != 2 {
		t.Fatalf("第二次 sync count 应为 2，实际 %d", got)
	}
	list, _ := musicListRaw(t, mux, sessA)
	if len(list) != 2 {
		t.Fatalf("整库同步后应只剩 2 条，实际 %d: %+v", len(list), list)
	}
	if list[0].PlaylistID != "p2" || list[1].PlaylistID != "p3" {
		t.Fatalf("同步后顺序应按传入顺序 [p2 p3]，实际 [%s %s]", list[0].PlaylistID, list[1].PlaylistID)
	}
	if list[0].Name != "歌单二（更新）" || list[0].Edited || list[0].Source != "local" ||
		!sameStrings(list[0].TrackIDs, []string{"t9"}) || list[0].UpdatedAt == "" {
		t.Fatalf("p2 内容不符: %+v", list[0])
	}
	if list[1].Name != "歌单三" || list[1].Source != "meting" ||
		!sameStrings(list[1].TrackIDs, []string{"t4"}) || list[1].UpdatedAt == "" {
		t.Fatalf("p3 内容不符: %+v", list[1])
	}
	// 同一批 sync 内 updated_at 统一
	if list[0].UpdatedAt != list[1].UpdatedAt {
		t.Fatalf("同批 sync 的 updated_at 应统一: %q != %q", list[0].UpdatedAt, list[1].UpdatedAt)
	}
	if n := musicRowCount(t, uidA); n != 2 {
		t.Fatalf("A 应有 2 行，实际 %d", n)
	}

	// 按 playlist_id 去重：后者覆盖内容，保留首次出现的位置
	w = musicSync(t, mux, sessA, []map[string]any{
		{"playlist_id": "d1", "name": "第一次", "track_ids": []string{"x"}},
		{"playlist_id": "d2", "name": "中间"},
		{"playlist_id": "d1", "name": "第二次", "track_ids": []string{"y", "z"}},
	})
	if got := countFromSyncResp(t, w); got != 2 {
		t.Fatalf("去重后 count 应为 2，实际 %d", got)
	}
	list, _ = musicListRaw(t, mux, sessA)
	if len(list) != 2 || list[0].PlaylistID != "d1" || list[1].PlaylistID != "d2" {
		t.Fatalf("去重应保留首次顺序 [d1 d2]: %+v", list)
	}
	if list[0].Name != "第二次" || !sameStrings(list[0].TrackIDs, []string{"y", "z"}) {
		t.Fatalf("重复 playlist_id 应后者覆盖前者: %+v", list[0])
	}

	// B 仍未受影响
	listB, _ := musicListRaw(t, mux, sessB)
	if len(listB) != 1 || listB[0].PlaylistID != "b-keep" {
		t.Fatalf("A 的同步影响了 B: %+v", listB)
	}
}

func TestMusicPlaylistDeleteIdempotent(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	_, sess := createMusicUser(t, "del-a")

	for _, id := range []string{"p1", "p2"} {
		if w := musicUpsert(t, mux, sess, map[string]any{"playlist_id": id, "name": id}); w.Code != http.StatusOK {
			t.Fatalf("准备 %s 失败: %d %s", id, w.Code, w.Body.String())
		}
	}

	// 第一次删除 → deleted=true，列表减少
	w := doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/p1", "", sess)
	if w.Code != http.StatusOK {
		t.Fatalf("DELETE 应返回 200，实际 %d: %s", w.Code, w.Body.String())
	}
	out := decodeMusicMap(t, w)
	if deleted, ok := out["deleted"].(bool); !ok || !deleted {
		t.Fatalf("首次删除应 deleted=true: %s", w.Body.String())
	}
	list, _ := musicListRaw(t, mux, sess)
	if len(list) != 1 || list[0].PlaylistID != "p2" {
		t.Fatalf("删除后应只剩 p2: %+v", list)
	}

	// 重复删除 → deleted=false（幂等）
	w = doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/p1", "", sess)
	if w.Code != http.StatusOK {
		t.Fatalf("重复 DELETE 应返回 200，实际 %d: %s", w.Code, w.Body.String())
	}
	out = decodeMusicMap(t, w)
	deleted, ok := out["deleted"].(bool)
	if !ok || deleted {
		t.Fatalf("重复删除应显式返回 deleted=false: %s", w.Body.String())
	}
	list, _ = musicListRaw(t, mux, sess)
	if len(list) != 1 || list[0].PlaylistID != "p2" {
		t.Fatalf("重复删除不应影响剩余歌单: %+v", list)
	}

	// 删除最后一个，列表为空数组
	w = doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/p2", "", sess)
	out = decodeMusicMap(t, w)
	if deleted, ok := out["deleted"].(bool); !ok || !deleted {
		t.Fatalf("删除 p2 应 deleted=true: %s", w.Body.String())
	}
	list, raw := musicListRaw(t, mux, sess)
	if len(list) != 0 {
		t.Fatalf("全部删除后列表应为空: %+v", list)
	}
	if arr, ok := raw["playlists"].([]any); !ok || len(arr) != 0 {
		t.Fatalf("全部删除后 playlists 应为 JSON []: %s", raw)
	}
}

func TestMusicPlaylistValidation(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	uid, sess := createMusicUser(t, "val-a")

	// 先写一条合法歌单，用于确认非法请求既不写入也不改动已有数据
	if w := musicUpsert(t, mux, sess, map[string]any{
		"playlist_id": "keep", "name": "保留", "track_ids": []string{"k1"},
	}); w.Code != http.StatusOK {
		t.Fatalf("准备 keep 失败: %d %s", w.Code, w.Body.String())
	}

	badTrackList := make([]string, 301)
	for i := range badTrackList {
		badTrackList[i] = fmt.Sprintf("t%d", i)
	}
	badCases := []struct {
		name    string
		body    map[string]any
		wantMsg string
	}{
		{"空 playlist_id", map[string]any{"playlist_id": ""}, "歌单 ID 不合法"},
		{"空白 playlist_id", map[string]any{"playlist_id": "   "}, "歌单 ID 不合法"},
		{"含斜杠 playlist_id", map[string]any{"playlist_id": "bad/id"}, "歌单 ID 不合法"},
		{"含空格 playlist_id", map[string]any{"playlist_id": "bad id"}, "歌单 ID 不合法"},
		{"含控制字符 playlist_id", map[string]any{"playlist_id": "bad\x01id"}, "歌单 ID 不合法"},
		{"超长 playlist_id", map[string]any{"playlist_id": strings.Repeat("a", 129)}, "歌单 ID 不合法"},
		{"非法字符 playlist_id", map[string]any{"playlist_id": "bad@id"}, "歌单 ID 不合法"},
		{"非 ASCII playlist_id", map[string]any{"playlist_id": "歌单"}, "歌单 ID 不合法"},
		{"name 超 200 字", map[string]any{"playlist_id": "ok-name", "name": strings.Repeat("歌", 201)}, "歌单名称最多 200 个字"},
		{"source 含空格", map[string]any{"playlist_id": "ok-src1", "source": "meting player"}, "歌单来源不合法"},
		{"source 含非法字符", map[string]any{"playlist_id": "ok-src2", "source": "meting!"}, "歌单来源不合法"},
		{"source 超长", map[string]any{"playlist_id": "ok-src3", "source": strings.Repeat("a", 33)}, "歌单来源不合法"},
		{"曲目超 300 首", map[string]any{"playlist_id": "ok-tracks1", "track_ids": badTrackList}, "歌单曲目最多 300 首"},
		{"空 track_id", map[string]any{"playlist_id": "ok-tracks2", "track_ids": []string{"t1", "   "}}, "曲目 ID 不合法"},
		{"track_id 含空格", map[string]any{"playlist_id": "ok-tracks3", "track_ids": []string{"bad id"}}, "曲目 ID 不合法"},
		{"track_id 含斜杠", map[string]any{"playlist_id": "ok-tracks4", "track_ids": []string{"bad/id"}}, "曲目 ID 不合法"},
		{"track_id 超长", map[string]any{"playlist_id": "ok-tracks5", "track_ids": []string{strings.Repeat("a", 65)}}, "曲目 ID 不合法"},
		{"track_id 非 ASCII", map[string]any{"playlist_id": "ok-tracks6", "track_ids": []string{"曲目"}}, "曲目 ID 不合法"},
	}
	for _, tc := range badCases {
		w := musicUpsert(t, mux, sess, tc.body)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("%s: 期望 400，实际 %d: %s", tc.name, w.Code, w.Body.String())
		}
		out := decodeMusicMap(t, w)
		if out["ok"] != false {
			t.Fatalf("%s: ok 应为 false: %s", tc.name, w.Body.String())
		}
		if tc.wantMsg != "" && out["msg"] != tc.wantMsg {
			t.Fatalf("%s: msg=%v，期望 %q", tc.name, out["msg"], tc.wantMsg)
		}
		if n := musicRowCount(t, uid); n != 1 {
			t.Fatalf("%s: 非法请求不应写入，行数=%d", tc.name, n)
		}
	}

	// 非法 JSON
	for _, tc := range []struct{ name, path, body string }{
		{"单条非法 JSON", "/api/v1/music/playlists", "{"},
		{"同步非法 JSON", "/api/v1/music/playlists/sync", "not-json"},
	} {
		w := doMusicJSON(t, mux, http.MethodPost, tc.path, tc.body, sess)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("%s: 期望 400，实际 %d: %s", tc.name, w.Code, w.Body.String())
		}
	}

	// sync 超 200 个歌单
	tooMany := make([]map[string]any, 201)
	for i := range tooMany {
		tooMany[i] = map[string]any{"playlist_id": fmt.Sprintf("s%d", i), "name": "批量"}
	}
	if w := musicSync(t, mux, sess, tooMany); w.Code != http.StatusBadRequest {
		t.Fatalf("超 200 个歌单应 400，实际 %d: %s", w.Code, w.Body.String())
	}

	// sync 中任意一条非法 → 400，且整批不写入、不清空已有数据
	w := musicSync(t, mux, sess, []map[string]any{
		{"playlist_id": "valid-in-batch", "name": "合法"},
		{"playlist_id": "bad id", "name": "非法"},
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("sync 含非法 playlist_id 应 400，实际 %d: %s", w.Code, w.Body.String())
	}
	if out := decodeMusicMap(t, w); out["msg"] != "歌单 ID 不合法" {
		t.Fatalf("sync 非法 playlist_id msg=%v", out["msg"])
	}
	w = musicSync(t, mux, sess, []map[string]any{
		{"playlist_id": "valid-in-batch2", "name": "合法"},
		{"playlist_id": "bad-track", "track_ids": []string{"bad id"}},
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("sync 含非法 track_id 应 400，实际 %d: %s", w.Code, w.Body.String())
	}
	list, _ := musicListRaw(t, mux, sess)
	if len(list) != 1 || list[0].PlaylistID != "keep" {
		t.Fatalf("非法 sync 不应改动已有歌单: %+v", list)
	}
	if n := musicRowCount(t, uid); n != 1 {
		t.Fatalf("非法 sync 不应写入，行数=%d", n)
	}

	// DELETE 非法 playlist_id：路径解码后含 `/`、空格，或空/控制字符/超长
	for _, rawID := range []string{"bad/id", "bad id"} {
		w := doMusicJSON(t, mux, http.MethodDelete, "/api/v1/music/playlists/"+url.PathEscape(rawID), "", sess)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("DELETE %q 应 400，实际 %d: %s", rawID, w.Code, w.Body.String())
		}
		if out := decodeMusicMap(t, w); out["msg"] != "歌单 ID 不合法" {
			t.Fatalf("DELETE %q msg=%v", rawID, out["msg"])
		}
	}
	for _, rawID := range []string{"", "   ", "bad\x01id", strings.Repeat("a", 129)} {
		req := httptest.NewRequest(http.MethodDelete, "/api/v1/music/playlists/placeholder", nil)
		req.AddCookie(&http.Cookie{Name: "clv_user", Value: sess})
		req.SetPathValue("id", rawID)
		w := httptest.NewRecorder()
		MusicPlaylistDelete(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("DELETE %q 应 400，实际 %d: %s", rawID, w.Code, w.Body.String())
		}
		if out := decodeMusicMap(t, w); out["msg"] != "歌单 ID 不合法" {
			t.Fatalf("DELETE %q msg=%v", rawID, out["msg"])
		}
	}

	// 边界值本身应被接受：128 字符 ID、200 rune 名称、32 字符来源、300 首曲目（含 64 字符 track_id）
	boundaryTracks := make([]string, 300)
	for i := range boundaryTracks {
		boundaryTracks[i] = fmt.Sprintf("trk%03d", i)
	}
	boundaryTracks[0] = strings.Repeat("x", 64)
	bw := musicUpsert(t, mux, sess, map[string]any{
		"playlist_id": strings.Repeat("a", 128),
		"name":        strings.Repeat("歌", 200),
		"source":      strings.Repeat("s", 32),
		"track_ids":   boundaryTracks,
	})
	bp := savedPlaylistFromResp(t, bw)
	if got := musicStr(t, bp, "playlist_id"); len(got) != 128 {
		t.Fatalf("128 字符 playlist_id 应被接受: %d", len(got))
	}
	if got := musicStr(t, bp, "name"); len([]rune(got)) != 200 {
		t.Fatalf("200 rune name 应被接受: %d", len([]rune(got)))
	}
	if got := musicStr(t, bp, "source"); len(got) != 32 {
		t.Fatalf("32 字符 source 应被接受: %d", len(got))
	}
	if tracks := musicTracks(t, bp); len(tracks) != 300 || len(tracks[0]) != 64 {
		t.Fatalf("300 首（含 64 字符 track_id）应被接受: n=%d firstLen=%d", len(tracks), len(tracks[0]))
	}
}

func TestMusicPlaylistSyncEmptyClearsOnlySelf(t *testing.T) {
	setupMusicTest(t)
	mux := musicTestMux()
	_, sessA := createMusicUser(t, "empty-a")
	_, sessB := createMusicUser(t, "empty-b")

	if w := musicUpsert(t, mux, sessA, map[string]any{"playlist_id": "a1", "name": "A"}); w.Code != http.StatusOK {
		t.Fatalf("A 创建失败: %d %s", w.Code, w.Body.String())
	}
	if w := musicUpsert(t, mux, sessB, map[string]any{"playlist_id": "b1", "name": "B"}); w.Code != http.StatusOK {
		t.Fatalf("B 创建失败: %d %s", w.Code, w.Body.String())
	}

	// 缺少 playlists 字段或为 null 不是“显式空数组”：400 且不清空
	for _, body := range []string{`{}`, `{"playlists":null}`} {
		w := doMusicJSON(t, mux, http.MethodPost, "/api/v1/music/playlists/sync", body, sessA)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("sync body %s 应 400，实际 %d: %s", body, w.Code, w.Body.String())
		}
	}
	listA, _ := musicListRaw(t, mux, sessA)
	if len(listA) != 1 || listA[0].PlaylistID != "a1" {
		t.Fatalf("缺失/ null playlists 不应清空 A 的歌单: %+v", listA)
	}

	// 显式空数组：清空本人，不影响 B
	w := musicSync(t, mux, sessA, []map[string]any{})
	if got := countFromSyncResp(t, w); got != 0 {
		t.Fatalf("空 sync count 应为 0，实际 %d", got)
	}
	listA, rawA := musicListRaw(t, mux, sessA)
	if len(listA) != 0 {
		t.Fatalf("空 sync 后 A 列表应为空: %+v", listA)
	}
	if arr, ok := rawA["playlists"].([]any); !ok || len(arr) != 0 {
		t.Fatalf("空 sync 后 A playlists 应为 JSON []: %s", rawA)
	}
	listB, _ := musicListRaw(t, mux, sessB)
	if len(listB) != 1 || listB[0].PlaylistID != "b1" {
		t.Fatalf("A 的空 sync 影响了 B: %+v", listB)
	}

	// 再次空 sync 幂等
	w = musicSync(t, mux, sessA, []map[string]any{})
	if got := countFromSyncResp(t, w); got != 0 {
		t.Fatalf("重复空 sync count 应为 0，实际 %d", got)
	}
}
