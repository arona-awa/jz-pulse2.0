package handlers

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"

	"clearlove/internal/models"
	"clearlove/internal/util"
)

type developer struct {
	Name    string
	Avatar  string
	Note    string
	Website string
}

const developerKey = "developer_profiles"

var developerMu sync.Mutex

func developerList() ([]developer, string, error) {
	var list []developer
	if raw, ok := models.GetSettingOK(developerKey); ok {
		if err := json.Unmarshal([]byte(raw), &list); err != nil {
			return nil, "", err
		}
	} else {
		// Keep old text-only installations readable until their first structured save.
		for _, line := range strings.Split(models.GetSetting("developers"), "\n") {
			if name := strings.TrimSpace(line); name != "" {
				list = append(list, developer{Name: name})
			}
		}
	}
	data, err := json.Marshal(list)
	return list, fmt.Sprintf("%x", sha256.Sum256(data)), err
}

func validWebsite(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil && !strings.ContainsAny(s, " \t\r\n")
}

// A URL-only bio doubles as a link, without repeating the same address.
func (p developer) BioLink() bool {
	return p.Website == "" && validWebsite(p.Note)
}

func AdminDeveloper(w http.ResponseWriter, r *http.Request) {
	if requireAdmin(w, r, models.PermSetting) == nil {
		return
	}
	redirect := func(msg string) {
		path := "/admin/settings"
		if msg != "" {
			path += "?team_error=" + url.QueryEscape(msg)
		} else {
			path += "?team_saved=1"
		}
		http.Redirect(w, r, path+"#developers", http.StatusSeeOther)
	}
	developerMu.Lock()
	defer developerMu.Unlock()
	list, rev, err := developerList()
	if err != nil || r.FormValue("revision") != rev {
		redirect("名单已变更或读取失败，请刷新后重试")
		return
	}
	action := r.FormValue("action")
	i, err := strconv.Atoi(r.FormValue("index"))
	if action != "add" && (err != nil || i < 0 || i >= len(list)) {
		redirect("无效的成员")
		return
	}
	var old, newAvatar string
	switch action {
	case "up", "down":
		j := i - 1
		if action == "down" {
			j = i + 1
		}
		if j < 0 || j >= len(list) {
			redirect("已到达列表边界")
			return
		}
		list[i], list[j] = list[j], list[i]
	case "delete":
		old = list[i].Avatar
		list = append(list[:i], list[i+1:]...)
	case "add", "edit":
		p := developer{Name: strings.TrimSpace(r.FormValue("name")), Note: strings.TrimSpace(r.FormValue("note")), Website: strings.TrimSpace(r.FormValue("website"))}
		if p.Name == "" || utf8.RuneCountInString(p.Name) > 100 || utf8.RuneCountInString(p.Note) > 1000 || len(p.Website) > 1024 || (p.Website != "" && !validWebsite(p.Website)) {
			redirect("请检查姓名、简介长度和个人网页地址（仅支持 http 或 https）")
			return
		}
		if action == "edit" {
			p.Avatar = list[i].Avatar
		}
		if r.FormValue("clear_avatar") == "1" {
			old = p.Avatar
			p.Avatar = ""
		}
		if r.MultipartForm != nil && len(r.MultipartForm.File["avatar"]) > 0 {
			newAvatar, err = util.SaveAvatar(r.MultipartForm.File["avatar"][0])
			if err != nil {
				redirect("上传失败：" + err.Error())
				return
			}
			if p.Avatar != "" {
				old = p.Avatar
			}
			p.Avatar = newAvatar
		}
		if action == "add" {
			list = append(list, p)
		} else {
			list[i] = p
		}
	default:
		redirect("未知操作")
		return
	}
	data, err := json.Marshal(list)
	if err != nil || models.SetSetting(developerKey, string(data)) != nil {
		if newAvatar != "" {
			util.RemoveAvatar(newAvatar)
		}
		redirect("保存失败，请稍后重试")
		return
	}
	if strings.HasPrefix(old, "/uploads/avatars/") {
		for _, p := range list {
			if p.Avatar == old {
				old = ""
				break
			}
		}
		if old != "" {
			util.RemoveAvatar(old)
		}
	}
	redirect("")
}
