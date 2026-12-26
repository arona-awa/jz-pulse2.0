package handlers

import (
	"os"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	"clearlove/internal/config"
)

func TestComputeAssetVersionFallback(t *testing.T) {
	// 没有 web/static 内容时回退为版本号本身
	if got := computeAssetVersion(fstest.MapFS{}); got != config.Version {
		t.Fatalf("空 FS 应回退为 %q，实际 %q", config.Version, got)
	}
}

func TestComputeAssetVersionHash(t *testing.T) {
	pattern := regexp.MustCompile(`^` + regexp.QuoteMeta(config.Version) + `-[0-9a-f]{12}$`)
	fsys := fstest.MapFS{
		"web/static/app.css": {Data: []byte("body{color:red}")},
		"web/static/app.js":  {Data: []byte("console.log(1)")},
	}
	got := computeAssetVersion(fsys)
	if !pattern.MatchString(got) {
		t.Fatalf("assetVer 格式异常: %q", got)
	}
	if again := computeAssetVersion(fsys); again != got {
		t.Fatalf("相同内容应得到相同 assetVer: %q != %q", got, again)
	}
	changed := fstest.MapFS{
		"web/static/app.css": {Data: []byte("body{color:blue}")},
		"web/static/app.js":  {Data: []byte("console.log(1)")},
	}
	if other := computeAssetVersion(changed); other == got {
		t.Fatalf("内容变化后 assetVer 应变化: %q", other)
	}
	// 真实仓库静态目录（测试工作目录为 internal/handlers）
	real := computeAssetVersion(os.DirFS("../.."))
	if real == config.Version || !pattern.MatchString(real) {
		t.Fatalf("web/static 的 assetVer 异常: %q", real)
	}
	t.Logf("web/static assetVer = %s", real)
}

func TestTemplatesUseAssetVerForStaticURLs(t *testing.T) {
	entries, err := os.ReadDir("../../web/templates")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".html") {
			continue
		}
		b, err := os.ReadFile("../../web/templates/" + e.Name())
		if err != nil {
			t.Fatal(err)
		}
		s := string(b)
		if strings.Contains(s, "?v={{.clvVersion}}") || strings.Contains(s, "?v={{$.clvVersion}}") {
			t.Errorf("%s 仍有静态资源使用 clvVersion 作为缓存版本", e.Name())
		}
	}
	layout, err := os.ReadFile("../../web/templates/layout.html")
	if err != nil {
		t.Fatal(err)
	}
	ls := string(layout)
	for _, want := range []string{
		`<meta name="clv-version" content="{{.clvVersion}}">`,
		`window.CLV.version='{{.clvVersion}}';`,
		`?v={{.assetVer}}`,
	} {
		if !strings.Contains(ls, want) {
			t.Errorf("layout.html 缺少: %s", want)
		}
	}
}
