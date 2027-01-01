package handlers

import "testing"

// TestSanitizePluginAsset 素材地址要能安全地注入页面（不含引号与尖括号）
func TestSanitizePluginAsset(t *testing.T) {
	cases := map[string]string{
		`/uploads/plugins/demo/a.png`:   `/uploads/plugins/demo/a.png`,
		`/uploads/plugins/demo/a'.png`:  `/uploads/plugins/demo/a.png`,
		`"/uploads/plugins/demo/a.png"`: `/uploads/plugins/demo/a.png`,
		`x"><script>alert(1)</script>`:  `xalert(1)`, // StripHTML 去掉标签，尖括号与引号也会被清除
	}
	for in, want := range cases {
		if got := sanitizePluginAsset(in); got != want {
			t.Errorf("sanitizePluginAsset(%q) = %q, 期望 %q", in, got, want)
		}
	}
}
