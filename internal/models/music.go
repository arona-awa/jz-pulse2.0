package models

import (
	"encoding/json"
	"fmt"
	"strings"

	"clearlove/internal/database"
)

// MusicPlaylist 用户音乐歌单。按登录用户隔离，track_ids 以 JSON 字符串数组存 TEXT。
type MusicPlaylist struct {
	PlaylistID string   `json:"playlist_id"`
	Name       string   `json:"name"`
	Source     string   `json:"source"`
	Edited     bool     `json:"edited"`
	TrackIDs   []string `json:"track_ids"`
	UpdatedAt  string   `json:"updated_at,omitempty"`
}

// decodeMusicTrackIDs 解析库中 track_ids；空值或损坏数据回退为空切片。
func decodeMusicTrackIDs(raw string) []string {
	out := []string{}
	if strings.TrimSpace(raw) == "" {
		return out
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil || out == nil {
		return []string{}
	}
	return out
}

// encodeMusicTrackIDs 将曲目列表编码为 JSON 数组字符串；nil 规范化为 []。
func encodeMusicTrackIDs(ids []string) (string, []string, error) {
	if ids == nil {
		ids = []string{}
	}
	b, err := json.Marshal(ids)
	if err != nil {
		return "", nil, err
	}
	return string(b), ids, nil
}

// ListMusicPlaylists 按插入顺序（id ASC）返回该用户的歌单；无数据时返回空切片。
func ListMusicPlaylists(userID int64) ([]MusicPlaylist, error) {
	list := make([]MusicPlaylist, 0)
	if database.DB == nil {
		return list, fmt.Errorf("数据库未连接")
	}
	rows, err := database.DB.Query(
		"SELECT playlist_id, IFNULL(name,''), IFNULL(source,''), IFNULL(edited,0), IFNULL(track_ids,''), IFNULL(updated_at,'') FROM music_playlists WHERE user_id=? ORDER BY id ASC",
		userID)
	if err != nil {
		return list, err
	}
	defer rows.Close()
	for rows.Next() {
		var p MusicPlaylist
		var edited int
		var rawTracks string
		if err := rows.Scan(&p.PlaylistID, &p.Name, &p.Source, &edited, &rawTracks, &p.UpdatedAt); err != nil {
			return list, err
		}
		p.Edited = edited != 0
		p.TrackIDs = decodeMusicTrackIDs(rawTracks)
		list = append(list, p)
	}
	if err := rows.Err(); err != nil {
		return list, err
	}
	return list, nil
}

// UpsertMusicPlaylist 单条真正 upsert（按 user_id + playlist_id 冲突更新）。
// updated_at 由服务端统一设置，忽略传入值。
func UpsertMusicPlaylist(userID int64, p MusicPlaylist) (MusicPlaylist, error) {
	if database.DB == nil {
		return p, fmt.Errorf("数据库未连接")
	}
	p.UpdatedAt = Now()
	trackJSON, ids, err := encodeMusicTrackIDs(p.TrackIDs)
	if err != nil {
		return p, err
	}
	p.TrackIDs = ids
	edited := 0
	if p.Edited {
		edited = 1
	}
	var query string
	if database.Driver == "mysql" {
		query = `INSERT INTO music_playlists(user_id,playlist_id,name,source,edited,track_ids,updated_at)
			VALUES(?,?,?,?,?,?,?)
			ON DUPLICATE KEY UPDATE name=VALUES(name),source=VALUES(source),edited=VALUES(edited),track_ids=VALUES(track_ids),updated_at=VALUES(updated_at)`
	} else {
		query = `INSERT INTO music_playlists(user_id,playlist_id,name,source,edited,track_ids,updated_at)
			VALUES(?,?,?,?,?,?,?)
			ON CONFLICT(user_id,playlist_id) DO UPDATE SET
				name=excluded.name,source=excluded.source,edited=excluded.edited,
				track_ids=excluded.track_ids,updated_at=excluded.updated_at`
	}
	if _, err := database.DB.Exec(query, userID, p.PlaylistID, p.Name, p.Source, edited, trackJSON, p.UpdatedAt); err != nil {
		return p, err
	}
	return p, nil
}

// DeleteMusicPlaylist 仅删除本人记录；返回是否确有删除。
func DeleteMusicPlaylist(userID int64, playlistID string) (bool, error) {
	if database.DB == nil {
		return false, fmt.Errorf("数据库未连接")
	}
	res, err := database.DB.Exec(
		"DELETE FROM music_playlists WHERE user_id=? AND playlist_id=?", userID, playlistID)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// SyncMusicPlaylists 整库同步：事务内先清空该用户歌单，再按传入顺序逐条插入。
// 所有记录共用同一系统时间；空 list 表示清空。出错回滚。
func SyncMusicPlaylists(userID int64, list []MusicPlaylist) (int, error) {
	if database.DB == nil {
		return 0, fmt.Errorf("数据库未连接")
	}
	tx, err := database.DB.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec("DELETE FROM music_playlists WHERE user_id=?", userID); err != nil {
		return 0, err
	}
	now := Now()
	const insert = "INSERT INTO music_playlists(user_id,playlist_id,name,source,edited,track_ids,updated_at) VALUES(?,?,?,?,?,?,?)"
	count := 0
	for _, p := range list {
		trackJSON, _, err := encodeMusicTrackIDs(p.TrackIDs)
		if err != nil {
			return 0, err
		}
		edited := 0
		if p.Edited {
			edited = 1
		}
		if _, err := tx.Exec(insert, userID, p.PlaylistID, p.Name, p.Source, edited, trackJSON, now); err != nil {
			return 0, err
		}
		count++
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}
