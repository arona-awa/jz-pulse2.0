package util

import (
	"strings"
	"testing"
)

func TestRenderMarkdownBasicsAndXSS(t *testing.T) {
	in := "# 标题一\n\n普通**加粗**和*斜体*以及~~删除~~与`code`。\n第二行保留换行。\n\n> 引用一段话\n\n- 列表一\n- [x] 已完成\n\n1. 第一步\n2. 第二步\n\n---\n\n[安全链接](https://dina-jz.top) 和 [危险链接](javascript:alert(1))\n\n```go\nfmt.Println(\"<script>x</script>\")\n```\n\n<script>alert('xss')</script>"
	got := string(RenderMarkdown(in))

	for _, want := range []string{
		"<h2>标题一</h2>",
		"<strong>加粗</strong>",
		"<em>斜体</em>",
		"<del>删除</del>",
		"<code>code</code>",
		"<br>第二行保留换行。",
		"<blockquote><p>引用一段话</p></blockquote>",
		"<ul><li>列表一</li>",
		`<li class="md-task is-done">`,
		"<ol><li>第一步</li><li>第二步</li></ol>",
		"<hr>",
		`<a href="https://dina-jz.top" target="_blank" rel="noopener noreferrer nofollow">安全链接</a>`,
		`<pre><code class="lang-go">fmt.Println(&#34;&lt;script&gt;x&lt;/script&gt;&#34;)</code></pre>`,
		"&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("RenderMarkdown missing %q\ngot: %s", want, got)
		}
	}

	for _, forbid := range []string{"<script>", "javascript:alert"} {
		if strings.Contains(strings.ToLower(got), forbid) {
			t.Errorf("RenderMarkdown leaked unsafe %q\ngot: %s", forbid, got)
		}
	}
}

func TestMarkdownPlain(t *testing.T) {
	in := "## 周末活动\n**地点**：北门 [地图](https://example.com)\n- 带学生证\n> 准时集合"
	got := MarkdownPlain(in)
	for _, want := range []string{"周末活动", "地点：北门 地图", "带学生证", "准时集合"} {
		if !strings.Contains(got, want) {
			t.Errorf("MarkdownPlain missing %q, got %q", want, got)
		}
	}
	if strings.Contains(got, "##") || strings.Contains(got, "**") || strings.Contains(got, "https://") {
		t.Errorf("MarkdownPlain retained raw syntax: %q", got)
	}
}
