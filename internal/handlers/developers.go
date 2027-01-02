package handlers

import "strings"

type developer struct {
	Name, Avatar, Note, Website, Label string
}

// Match by name so editing or reordering the admin list keeps the right portrait.
func developerList(raw string) []developer {
	profiles := []developer{
		{Name: "EMC2JTY", Avatar: "emc2jty.jpg", Website: "https://blog.emc2jty.vip"},
		{Name: "阿罗娜_awa", Avatar: "arona.jpg", Website: "https://arona-awa.top"},
		{Name: "SfHeMgC2H6", Avatar: "sfhemgc2h6.jpg"},
		{Name: "ETO-1248", Avatar: "eto.jpg"},
	}
	var list []developer
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		person := developer{Name: line}
		for _, p := range profiles {
			rest, ok := strings.CutPrefix(line, p.Name)
			if !ok || (rest != "" && strings.TrimSpace(rest) == rest && !strings.HasPrefix(rest, "（")) {
				continue
			}
			p.Note = strings.TrimSpace(rest)
			if p.Website != "" {
				for _, label := range []string{p.Website, strings.TrimPrefix(p.Website, "https://")} {
					if p.Note == label || strings.HasSuffix(p.Note, " "+label) {
						p.Label = label
						p.Note = strings.TrimSpace(strings.TrimSuffix(p.Note, label))
						break
					}
				}
			}
			person = p
			break
		}
		list = append(list, person)
	}
	return list
}
