package handlers

import (
	"strings"
	"testing"
)

func TestServiceWorkerNoUnversionedPrecache(t *testing.T) {
	s := serviceWorkerJS
	for _, bad := range []string{"clv-shell-v3", "const SHELL", "c.add(", "'/static/app.css'", "'/static/app.js'"} {
		if strings.Contains(s, bad) {
			t.Errorf("serviceWorkerJS 不应包含 %q", bad)
		}
	}
	for _, want := range []string{
		"clv-shell-v4",
		"__ASSET_VER__",
		"self.skipWaiting()",
		"OFFLINE_HTML",
		"addEventListener('push'",
		"addEventListener('notificationclick'",
		"url.pathname.startsWith('/static/') || url.pathname.startsWith('/uploads/')",
	} {
		if !strings.Contains(s, want) {
			t.Errorf("serviceWorkerJS 缺少 %q", want)
		}
	}
}
