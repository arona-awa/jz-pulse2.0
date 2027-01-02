// 用户协议、隐私政策、儿童隐私政策与使用手册页面。
package handlers

import "net/http"

// TermsPage 用户协议
func TermsPage(w http.ResponseWriter, r *http.Request) {
	Render(w, r, "layout.html", "pg_terms", nil)
}

// PrivacyPage 隐私政策
func PrivacyPage(w http.ResponseWriter, r *http.Request) {
	Render(w, r, "layout.html", "pg_privacy", nil)
}

// ChildPrivacyPage 儿童隐私政策
func ChildPrivacyPage(w http.ResponseWriter, r *http.Request) {
	Render(w, r, "layout.html", "pg_child_privacy", nil)
}

// ManualPage 兼容旧书签，手册在空间内显示。
func ManualPage(w http.ResponseWriter, r *http.Request) {
	http.Redirect(w, r, "/user#settings/manual", http.StatusFound)
}
