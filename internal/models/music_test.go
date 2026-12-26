package models

import (
	"path/filepath"
	"testing"

	"clearlove/internal/config"
	"clearlove/internal/database"
)

func setupMusicModelTest(t *testing.T) {
	t.Helper()
	root := t.TempDir()
	oldCfg := config.Cfg
	oldDriver := database.Driver
	config.Cfg = config.Config{
		DataDir: root, UploadDir: filepath.Join(root, "uploads"),
		DBType: "sqlite", SQLitePath: filepath.Join(root, "music.db"),
		Installed: true, Secret: "music-model-test-secret-0123456789",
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

func createMusicModelUser(t *testing.T, name string) int64 {
	t.Helper()
	res, err := database.DB.Exec(
		"INSERT INTO users(username,email,password,status,created_at) VALUES(?,?,?,1,?)",
		name, name+"@example.com", "x", Now())
	if err != nil {
		t.Fatal(err)
	}
	uid, err := res.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	return uid
}

func TestMusicPlaylistModelUpsertListCorruptTracks(t *testing.T) {
	setupMusicModelTest(t)
	uid := createMusicModelUser(t, "model-a")
	other := createMusicModelUser(t, "model-other")

	saved, err := UpsertMusicPlaylist(uid, MusicPlaylist{
		PlaylistID: "p1", Name: "歌单一", Source: "meting", Edited: true,
		TrackIDs: nil, UpdatedAt: "客户端传入应被忽略",
	})
	if err != nil {
		t.Fatal(err)
	}
	if saved.UpdatedAt == "" || saved.UpdatedAt == "客户端传入应被忽略" {
		t.Fatalf("UpdatedAt 应由服务端统一设置: %q", saved.UpdatedAt)
	}
	if saved.TrackIDs == nil || len(saved.TrackIDs) != 0 {
		t.Fatalf("nil track_ids 应规范化为空切片: %#v", saved.TrackIDs)
	}
	var rawTracks string
	if err := database.DB.QueryRow(
		"SELECT track_ids FROM music_playlists WHERE user_id=? AND playlist_id='p1'", uid,
	).Scan(&rawTracks); err != nil {
		t.Fatal(err)
	}
	if rawTracks != "[]" {
		t.Fatalf("空曲目应存为 JSON []，实际 %q", rawTracks)
	}

	saved2, err := UpsertMusicPlaylist(uid, MusicPlaylist{
		PlaylistID: "p2", Name: "歌单二", Source: "local", Edited: true,
		TrackIDs: []string{"t1", "t2"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if saved2.TrackIDs == nil || len(saved2.TrackIDs) != 2 {
		t.Fatalf("TrackIDs 不应丢失: %#v", saved2.TrackIDs)
	}
	var rawTracks2 string
	if err := database.DB.QueryRow(
		"SELECT track_ids FROM music_playlists WHERE user_id=? AND playlist_id='p2'", uid,
	).Scan(&rawTracks2); err != nil {
		t.Fatal(err)
	}
	if rawTracks2 != `["t1","t2"]` {
		t.Fatalf("track_ids 应以 JSON 数组字符串存储，实际 %q", rawTracks2)
	}

	// 同 ID 再 upsert 只更新，不新增行
	if _, err := UpsertMusicPlaylist(uid, MusicPlaylist{
		PlaylistID: "p1", Name: "改名", Source: "local", Edited: false,
		TrackIDs: []string{"t9"},
	}); err != nil {
		t.Fatal(err)
	}
	list, err := ListMusicPlaylists(uid)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 {
		t.Fatalf("同 ID upsert 后应只有 2 行: %+v", list)
	}
	if list[0].PlaylistID != "p1" || list[1].PlaylistID != "p2" {
		t.Fatalf("List 应按 id ASC 返回插入顺序: %+v", list)
	}
	if list[0].Name != "改名" || list[0].Edited || list[0].Source != "local" ||
		len(list[0].TrackIDs) != 1 || list[0].TrackIDs[0] != "t9" {
		t.Fatalf("p1 更新结果不符: %+v", list[0])
	}
	if !list[1].Edited || list[1].Name != "歌单二" {
		t.Fatalf("edited 整数应还原为 bool true: %+v", list[1])
	}

	// 无数据用户返回空切片（非 nil）
	empty, err := ListMusicPlaylists(other)
	if err != nil {
		t.Fatal(err)
	}
	if empty == nil || len(empty) != 0 {
		t.Fatalf("无歌单用户应返回空切片而非 nil: %#v", empty)
	}

	// track_ids 损坏 / 空 / null 均回退空切片且不报错
	for _, raw := range []string{"{bad", "", "null", "{}", "123"} {
		if _, err := database.DB.Exec(
			"UPDATE music_playlists SET track_ids=? WHERE user_id=? AND playlist_id='p2'", raw, uid,
		); err != nil {
			t.Fatal(err)
		}
		list, err := ListMusicPlaylists(uid)
		if err != nil {
			t.Fatalf("track_ids=%q 不应导致 List 报错: %v", raw, err)
		}
		if len(list) != 2 || list[1].TrackIDs == nil || len(list[1].TrackIDs) != 0 {
			t.Fatalf("track_ids=%q 应回退为空切片: %#v", raw, list)
		}
	}
}

func TestMusicPlaylistModelSyncDeleteAndRollback(t *testing.T) {
	setupMusicModelTest(t)
	uid := createMusicModelUser(t, "sync-model-a")
	other := createMusicModelUser(t, "sync-model-b")

	if _, err := UpsertMusicPlaylist(uid, MusicPlaylist{PlaylistID: "old", Name: "旧"}); err != nil {
		t.Fatal(err)
	}
	if _, err := UpsertMusicPlaylist(other, MusicPlaylist{PlaylistID: "other", Name: "他人"}); err != nil {
		t.Fatal(err)
	}

	n, err := SyncMusicPlaylists(uid, []MusicPlaylist{
		{PlaylistID: "p1", Name: "一", Source: "meting", Edited: true, TrackIDs: []string{"a"}, UpdatedAt: "ignored"},
		{PlaylistID: "p2", Name: "二", Source: "local", TrackIDs: nil},
	})
	if err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("sync 应返回插入数量 2，实际 %d", n)
	}
	list, err := ListMusicPlaylists(uid)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].PlaylistID != "p1" || list[1].PlaylistID != "p2" {
		t.Fatalf("sync 后应按传入顺序返回 [p1 p2]: %+v", list)
	}
	if list[0].UpdatedAt == "" || list[0].UpdatedAt == "ignored" || list[1].UpdatedAt != list[0].UpdatedAt {
		t.Fatalf("sync 应统一使用服务端时间: p1=%q p2=%q", list[0].UpdatedAt, list[1].UpdatedAt)
	}
	if !list[0].Edited || len(list[0].TrackIDs) != 1 || list[0].TrackIDs[0] != "a" {
		t.Fatalf("p1 字段不符: %+v", list[0])
	}
	if list[1].TrackIDs == nil || len(list[1].TrackIDs) != 0 {
		t.Fatalf("sync 中 nil track_ids 应存为 []: %#v", list[1].TrackIDs)
	}

	// 出错回滚：重复 playlist_id 触发唯一约束，原有数据应保持不变
	if _, err := SyncMusicPlaylists(uid, []MusicPlaylist{
		{PlaylistID: "d1", Name: "A"},
		{PlaylistID: "d1", Name: "B"},
	}); err == nil {
		t.Fatal("重复 playlist_id 应导致 sync 失败")
	}
	list, err = ListMusicPlaylists(uid)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].PlaylistID != "p1" || list[1].PlaylistID != "p2" {
		t.Fatalf("失败的 sync 应回滚，原有歌单应保留: %+v", list)
	}

	// 空 list 清空本人，不影响其他用户
	n, err = SyncMusicPlaylists(uid, nil)
	if err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("空 sync 应返回 0，实际 %d", n)
	}
	list, err = ListMusicPlaylists(uid)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 0 {
		t.Fatalf("空 sync 后本人歌单应清空: %+v", list)
	}
	otherList, err := ListMusicPlaylists(other)
	if err != nil {
		t.Fatal(err)
	}
	if len(otherList) != 1 || otherList[0].PlaylistID != "other" {
		t.Fatalf("空 sync 不应影响其他用户: %+v", otherList)
	}

	// 删除仅限本人
	if ok, err := DeleteMusicPlaylist(uid, "other"); err != nil || ok {
		t.Fatalf("删除他人歌单应返回 false: ok=%v err=%v", ok, err)
	}
	if ok, err := DeleteMusicPlaylist(other, "other"); err != nil || !ok {
		t.Fatalf("删除本人歌单应返回 true: ok=%v err=%v", ok, err)
	}
	if ok, err := DeleteMusicPlaylist(other, "other"); err != nil || ok {
		t.Fatalf("重复删除应返回 false: ok=%v err=%v", ok, err)
	}
}
