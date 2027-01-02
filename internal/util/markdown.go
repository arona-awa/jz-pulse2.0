// Package util 提供零依赖、防 XSS 的帖子 Markdown 渲染与纯文本摘要提取。
package util

import (
	"html"
	"html/template"
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	reHeading      = regexp.MustCompile(`^(#{1,4})\s+(.+?)\s*#*$`)
	reHR           = regexp.MustCompile(`^(?:---+|\*\*\*+|___+)\s*$`)
	reOrderedItem  = regexp.MustCompile(`^\d+\.\s+(.*)$`)
	reUnordered    = regexp.MustCompile(`^[-*+]\s+(.*)$`)
	reTaskItem     = regexp.MustCompile(`^\[([ xX])\]\s+(.*)$`)
	reFenceOpen    = regexp.MustCompile("^```([a-zA-Z0-9_-]{0,24})\\s*$")
	reStripCodeBlk = regexp.MustCompile("(?s)```[a-zA-Z0-9_-]*\\n?(.*?)```")
	reStripLink    = regexp.MustCompile(`\[([^\]]+)\]\(([^)\s]+)\)`)
	reStripInline  = regexp.MustCompile("`([^`]+)`|\\*\\*([^*]+)\\*\\*|__([^_]+)__|~~([^~]+)~~|\\*([^*]+)\\*")
)

// isSafeMarkdownURL 仅允许 http/https 与站内相对路径，拦截 javascript:/data:/vbscript: 等危险协议。
func isSafeMarkdownURL(raw string) bool {
	u := strings.TrimSpace(raw)
	if u == "" {
		return false
	}
	if strings.HasPrefix(u, "/") && !strings.HasPrefix(u, "//") {
		return true
	}
	low := strings.ToLower(u)
	return strings.HasPrefix(low, "https://") || strings.HasPrefix(low, "http://")
}

// RenderMarkdown 将用户输入的 Markdown 渲染为安全 HTML。
// 所有原始文本先做 HTML 转义，杜绝任意原始 HTML / 脚本注入；保留单换行以兼容旧版纯文本帖子。
func RenderMarkdown(src string) template.HTML {
	if strings.TrimSpace(src) == "" {
		return ""
	}
	norm := strings.ReplaceAll(src, "\r\n", "\n")
	norm = strings.ReplaceAll(norm, "\r", "\n")
	lines := strings.Split(norm, "\n")

	var out strings.Builder
	i := 0
	for i < len(lines) {
		line := lines[i]
		trimmed := strings.TrimSpace(line)

		if trimmed == "" {
			i++
			continue
		}

		// 围栏代码块 ```lang ... ```
		if m := reFenceOpen.FindStringSubmatch(trimmed); m != nil {
			lang := m[1]
			i++
			var codeLines []string
			for i < len(lines) && strings.TrimSpace(lines[i]) != "```" {
				codeLines = append(codeLines, lines[i])
				i++
			}
			if i < len(lines) && strings.TrimSpace(lines[i]) == "```" {
				i++
			}
			out.WriteString("<pre><code")
			if lang != "" {
				out.WriteString(` class="lang-` + html.EscapeString(lang) + `"`)
			}
			out.WriteString(">")
			out.WriteString(html.EscapeString(strings.Join(codeLines, "\n")))
			out.WriteString("</code></pre>")
			continue
		}

		// 标题 #..#### -> h2..h5（不占用页面主 h1）
		if m := reHeading.FindStringSubmatch(trimmed); m != nil {
			lvl := len(m[1]) + 1
			if lvl > 5 {
				lvl = 5
			}
			tag := string(rune('0' + lvl))
			out.WriteString("<h" + tag + ">")
			out.WriteString(renderInlineMarkdown(m[2]))
			out.WriteString("</h" + tag + ">")
			i++
			continue
		}

		// 分割线 --- / *** / ___
		if reHR.MatchString(trimmed) {
			out.WriteString("<hr>")
			i++
			continue
		}

		// 引用块 > ...
		if strings.HasPrefix(trimmed, ">") {
			var qLines []string
			for i < len(lines) {
				t := strings.TrimSpace(lines[i])
				if !strings.HasPrefix(t, ">") {
					break
				}
				content := strings.TrimPrefix(t, ">")
				content = strings.TrimPrefix(content, " ")
				qLines = append(qLines, content)
				i++
			}
			out.WriteString("<blockquote>")
			out.WriteString(string(RenderMarkdown(strings.Join(qLines, "\n"))))
			out.WriteString("</blockquote>")
			continue
		}

		// 无序列表 / 任务列表
		if reUnordered.MatchString(trimmed) {
			out.WriteString("<ul>")
			for i < len(lines) {
				t := strings.TrimSpace(lines[i])
				m := reUnordered.FindStringSubmatch(t)
				if m == nil {
					break
				}
				item := m[1]
				if tm := reTaskItem.FindStringSubmatch(item); tm != nil {
					checked := tm[1] == "x" || tm[1] == "X"
					if checked {
						out.WriteString(`<li class="md-task is-done"><span class="md-check" aria-hidden="true">✓</span>`)
					} else {
						out.WriteString(`<li class="md-task"><span class="md-check" aria-hidden="true"></span>`)
					}
					out.WriteString(renderInlineMarkdown(tm[2]))
					out.WriteString("</li>")
				} else {
					out.WriteString("<li>")
					out.WriteString(renderInlineMarkdown(item))
					out.WriteString("</li>")
				}
				i++
			}
			out.WriteString("</ul>")
			continue
		}

		// 有序列表
		if reOrderedItem.MatchString(trimmed) {
			out.WriteString("<ol>")
			for i < len(lines) {
				t := strings.TrimSpace(lines[i])
				m := reOrderedItem.FindStringSubmatch(t)
				if m == nil {
					break
				}
				out.WriteString("<li>")
				out.WriteString(renderInlineMarkdown(m[1]))
				out.WriteString("</li>")
				i++
			}
			out.WriteString("</ol>")
			continue
		}

		// 普通段落：连续非块级行合并，段内单换行保留为 <br>
		var pLines []string
		for i < len(lines) {
			t := strings.TrimSpace(lines[i])
			if t == "" || reFenceOpen.MatchString(t) || reHeading.MatchString(t) ||
				reHR.MatchString(t) || strings.HasPrefix(t, ">") ||
				reUnordered.MatchString(t) || reOrderedItem.MatchString(t) {
				break
			}
			pLines = append(pLines, renderInlineMarkdown(lines[i]))
			i++
		}
		if len(pLines) > 0 {
			out.WriteString("<p>")
			out.WriteString(strings.Join(pLines, "<br>"))
			out.WriteString("</p>")
		}
	}

	return template.HTML(out.String())
}

// renderInlineMarkdown 解析单行内联 Markdown（代码、链接、粗体、斜体、删除线），所有文本安全转义。
func renderInlineMarkdown(s string) string {
	var out strings.Builder
	n := len(s)
	i := 0
	for i < n {
		// 反斜杠转义（仅针对 Markdown 标点）
		if s[i] == '\\' && i+1 < n && strings.ContainsRune(`\*_~[]()>`+"`#", rune(s[i+1])) {
			out.WriteString(html.EscapeString(string(s[i+1])))
			i += 2
			continue
		}

		// 行内代码 `code`
		if s[i] == '`' {
			if end := strings.IndexByte(s[i+1:], '`'); end > 0 {
				code := s[i+1 : i+1+end]
				out.WriteString("<code>" + html.EscapeString(code) + "</code>")
				i += end + 2
				continue
			}
		}

		// 链接 [label](url)
		if s[i] == '[' {
			if closeBracket := strings.IndexByte(s[i+1:], ']'); closeBracket > 0 {
				afterBracket := i + 1 + closeBracket + 1
				if afterBracket < n && s[afterBracket] == '(' {
					if closeParen := strings.IndexByte(s[afterBracket+1:], ')'); closeParen > 0 {
						label := s[i+1 : i+1+closeBracket]
						rawURL := strings.TrimSpace(s[afterBracket+1 : afterBracket+1+closeParen])
						if isSafeMarkdownURL(rawURL) {
							out.WriteString(`<a href="` + html.EscapeString(rawURL) + `" target="_blank" rel="noopener noreferrer nofollow">`)
							out.WriteString(renderInlineMarkdown(label))
							out.WriteString("</a>")
						} else {
							out.WriteString(renderInlineMarkdown(label))
						}
						i = afterBracket + 1 + closeParen + 1
						continue
					}
				}
			}
		}

		// 粗体 **...** 或 __...__
		if i+1 < n && ((s[i] == '*' && s[i+1] == '*') || (s[i] == '_' && s[i+1] == '_')) {
			delim := s[i : i+2]
			if end := strings.Index(s[i+2:], delim); end > 0 {
				inner := s[i+2 : i+2+end]
				if strings.TrimSpace(inner) != "" {
					out.WriteString("<strong>" + renderInlineMarkdown(inner) + "</strong>")
					i += end + 4
					continue
				}
			}
		}

		// 删除线 ~~...~~
		if i+1 < n && s[i] == '~' && s[i+1] == '~' {
			if end := strings.Index(s[i+2:], "~~"); end > 0 {
				inner := s[i+2 : i+2+end]
				if strings.TrimSpace(inner) != "" {
					out.WriteString("<del>" + renderInlineMarkdown(inner) + "</del>")
					i += end + 4
					continue
				}
			}
		}

		// 斜体 *...*（非双星号，首尾不为空格）
		if s[i] == '*' && (i+1 < n && s[i+1] != '*' && s[i+1] != ' ') {
			if end := findSingleDelimiter(s, i+1, '*'); end > i+1 && s[end-1] != ' ' {
				inner := s[i+1 : end]
				out.WriteString("<em>" + renderInlineMarkdown(inner) + "</em>")
				i = end + 1
				continue
			}
		}

		_, size := utf8.DecodeRuneInString(s[i:])
		if size <= 0 {
			size = 1
		}
		out.WriteString(html.EscapeString(s[i : i+size]))
		i += size
	}
	return out.String()
}

func findSingleDelimiter(s string, start int, ch byte) int {
	for j := start; j < len(s); j++ {
		if s[j] == '\\' {
			j++
			continue
		}
		if s[j] == ch {
			if j+1 < len(s) && s[j+1] == ch {
				j++
				continue
			}
			return j
		}
	}
	return -1
}

// MarkdownPlain 去除常见 Markdown 标记，供信息流卡片与搜索结果展示清爽摘要。
func MarkdownPlain(src string) string {
	if src == "" {
		return ""
	}
	s := strings.ReplaceAll(src, "\r\n", "\n")
	s = reStripCodeBlk.ReplaceAllString(s, "$1")
	s = reStripLink.ReplaceAllString(s, "$1")
	lines := strings.Split(s, "\n")
	for idx, line := range lines {
		t := strings.TrimSpace(line)
		if m := reHeading.FindStringSubmatch(t); m != nil {
			t = m[2]
		} else if reHR.MatchString(t) {
			t = ""
		} else if strings.HasPrefix(t, ">") {
			t = strings.TrimSpace(strings.TrimPrefix(t, ">"))
		} else if m := reUnordered.FindStringSubmatch(t); m != nil {
			t = m[1]
			if tm := reTaskItem.FindStringSubmatch(t); tm != nil {
				t = tm[2]
			}
		} else if m := reOrderedItem.FindStringSubmatch(t); m != nil {
			t = m[1]
		}
		for {
			next := reStripInline.ReplaceAllStringFunc(t, func(match string) string {
				sub := reStripInline.FindStringSubmatch(match)
				for k := 1; k < len(sub); k++ {
					if sub[k] != "" {
						return sub[k]
					}
				}
				return match
			})
			if next == t {
				break
			}
			t = next
		}
		lines[idx] = t
	}
	var kept []string
	for _, l := range lines {
		if strings.TrimSpace(l) != "" {
			kept = append(kept, l)
		}
	}
	return strings.Join(kept, "\n")
}

// NormalizePostContent preserves literal HTML, indentation, tabs and line breaks.
func NormalizePostContent(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	return strings.ReplaceAll(ctrlRe.ReplaceAllString(s, ""), "\x7f", "")
}

// PostText returns the readable text for excerpts, without altering the stored source.
func PostText(src string, isMarkdown bool) string {
	if isMarkdown {
		return MarkdownPlain(src)
	}
	return src
}
