package handlers

import (
	"clearlove/internal/util"
	"embed"
	"encoding/json"
	"html"
	"html/template"
	"net/http"
	"regexp"
	"strings"
)

//go:embed locales/*.json
var localeFiles embed.FS
var messages = map[string]map[string]string{}
var languageTemplates map[string]*template.Template
var scripts = map[string][]byte{}

func init() {
	for _, lang := range []string{"en", "ja", "es"} {
		raw, err := localeFiles.ReadFile("locales/" + lang + ".json")
		if err != nil {
			panic(err)
		}
		var m map[string]string
		if err = json.Unmarshal(raw, &m); err != nil {
			panic(err)
		}
		messages[lang] = m
		js, err := json.Marshal(m)
		if err != nil {
			panic(err)
		}
		scripts[lang] = append(append([]byte("window.CLV.messages="), js...), ';')
	}
}

func LanguageScript(w http.ResponseWriter, r *http.Request) {
	b, ok := scripts[r.PathValue("lang")]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Write(b)
}

func setLanguageCookie(w http.ResponseWriter, r *http.Request, lang string) {
	http.SetCookie(w, &http.Cookie{Name: "clv_lang", Value: lang, Path: "/", MaxAge: 31536000, Secure: util.IsHTTPS(r), SameSite: http.SameSiteLaxMode})
}

func translate(lang, s string) string {
	if v := messages[lang][s]; v != "" {
		return v
	}
	return s
}

func pageTemplates(data any) *template.Template {
	if d, ok := data.(map[string]any); ok {
		lang, _ := d["lang"].(string)
		if t := languageTemplates[lang]; t != nil {
			return t
		}
	}
	return Tmpl
}

// Translate only literal template text, before rendering any user data.
type localizedFS struct {
	embed.FS
	lang string
}

var fragments = regexp.MustCompile(`(?s){{.*?}}|<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->|[^<>"'{}\r\n]+`)
var literalEscaper = strings.NewReplacer("{", "&#123;", "}", "&#125;")

func (f localizedFS) ReadFile(path string) ([]byte, error) {
	raw, err := f.FS.ReadFile(path)
	if err != nil || f.lang == "zh" {
		return raw, err
	}
	src := strings.ReplaceAll(string(raw), "value=\"匿名\"", "value=\"&#21311;&#21517;\"")
	result := fragments.ReplaceAllStringFunc(src, func(s string) string {
		key := strings.TrimSpace(s)
		v := messages[f.lang][key]
		if v == "" || strings.HasPrefix(key, "{{") || strings.HasPrefix(key, "<") {
			return s
		}
		return strings.Replace(s, key, literalEscaper.Replace(html.EscapeString(v)), 1)
	})
	return []byte(result), nil
}
