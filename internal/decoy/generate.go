package decoy

import (
	"errors"
	"fmt"
	"html"
	"math/rand/v2"
	"strings"
	"time"
)

// Options of a generated page; empty fields are chosen at random (the language: Russian).
type Options struct {
	Title string `json:"title"`
	Topic string `json:"topic"`
	Lang  string `json:"lang"`
}

var errOptions = errors.New("unknown topic or language")

// Generate builds a small one-page website: text, palette, layout and markup names are drawn at
// random, so two servers do not show the same page. It loads nothing from other sites and has no
// scripts. The page is a draft for the owner to edit, not a disguise that nobody could recognise.
func Generate(o Options) (string, error) {
	if o.Lang == "" {
		o.Lang = "ru"
	}
	if o.Topic == "" {
		o.Topic = topics[rand.IntN(len(topics))]
	}
	t, ok := texts[o.Lang][o.Topic]
	if !ok {
		return "", errOptions
	}
	if o.Title == "" {
		o.Title = pick(t.names)
	}
	b := builder{lang: o.Lang, title: o.Title, text: t, class: map[string]string{}, used: map[string]bool{}}
	return b.page(), nil
}

func pick[T any](list []T) T { return list[rand.IntN(len(list))] }

// some returns n different elements in random order.
func some[T any](list []T, n int) []T {
	out := []T{}
	for _, i := range rand.Perm(len(list))[:min(n, len(list))] {
		out = append(out, list[i])
	}
	return out
}

func between(low, high int) int { return low + rand.IntN(high-low+1) }

type builder struct {
	lang, title string
	text        text
	class       map[string]string
	used        map[string]bool
}

// name gives a part of the page a class name of its own in every generated page.
func (b *builder) name(part string) string {
	if c, ok := b.class[part]; ok {
		return c
	}
	for {
		c := pick(nameHeads) + pick([]string{"-", "_", ""}) + pick(nameTails)
		if !b.used[c] {
			b.used[c], b.class[part] = true, c
			return c
		}
	}
}

func (b *builder) page() string {
	w := words[b.lang]
	esc := html.EscapeString
	c := b.name
	sections := []string{b.items(), b.about()}
	if rand.IntN(2) == 0 {
		sections = append(sections, b.notes())
	}
	rand.Shuffle(len(sections), func(i, j int) { sections[i], sections[j] = sections[j], sections[i] })
	lead := pick(b.text.leads)
	nav := ""
	if rand.IntN(3) > 0 {
		nav = fmt.Sprintf("<nav><a href=\"#%s\">%s</a> <a href=\"#%s\">%s</a></nav>", c("items"), esc(b.text.itemsTitle), c("about"), esc(w.about))
	}
	head := fmt.Sprintf("<header class=\"%s\"><a class=\"%s\" href=\"/\">%s</a>%s</header>", c("top"), c("brand"), esc(b.title), nav)
	art := ""
	if rand.IntN(3) > 0 {
		art = b.art()
	}
	hero := fmt.Sprintf("<section class=\"%s\"><div><h1>%s</h1><p>%s</p></div>%s</section>", c("hero"), esc(pick(b.text.slogans)), esc(lead), art)
	description := ""
	if rand.IntN(4) > 0 {
		description = "<meta name=\"description\" content=\"" + esc(lead) + "\">\n"
	}
	year := time.Now().Year()
	years := fmt.Sprint(year)
	if since := between(0, 7); since > 0 {
		years = fmt.Sprintf("%d–%d", year-since, year)
	}
	return "<!doctype html>\n<html lang=\"" + b.lang + "\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>" +
		esc(b.title) + pick([]string{" — ", " · ", " | "}) + esc(b.text.subject) + "</title>\n" + description +
		"<style>\n" + b.style() + "</style>\n</head>\n<body>\n" + head + "\n<main>\n" + hero + "\n" + strings.Join(sections, "\n") +
		"\n</main>\n<footer class=\"" + c("foot") + "\">© " + years + " " + esc(b.title) + "</footer>\n</body>\n</html>\n"
}

func (b *builder) items() string {
	var out strings.Builder
	fmt.Fprintf(&out, "<section id=\"%s\"><h2>%s</h2><div class=\"%s\">", b.name("items"), html.EscapeString(b.text.itemsTitle), b.name("grid"))
	for _, item := range some(b.text.items, between(3, 6)) {
		fmt.Fprintf(&out, "\n<article class=\"%s\"><h3>%s</h3><p>%s</p></article>", b.name("card"), html.EscapeString(item[0]), html.EscapeString(item[1]))
	}
	return out.String() + "\n</div></section>"
}

func (b *builder) about() string {
	return fmt.Sprintf("<section id=\"%s\"><h2>%s</h2><p>%s</p></section>", b.name("about"), html.EscapeString(words[b.lang].about), html.EscapeString(strings.Join(some(b.text.about, between(2, 3)), " ")))
}

func (b *builder) notes() string {
	var out strings.Builder
	fmt.Fprintf(&out, "<section class=\"%s\"><h2>%s</h2><ul>", b.name("notes"), html.EscapeString(words[b.lang].notes))
	for _, note := range some(b.text.notes, between(2, 3)) {
		fmt.Fprintf(&out, "<li>%s</li>", html.EscapeString(note))
	}
	return out.String() + "</ul></section>"
}

// art is an abstract drawing in the page's own colours.
func (b *builder) art() string {
	var out strings.Builder
	fmt.Fprintf(&out, "<svg class=\"%s\" viewBox=\"0 0 320 200\" aria-hidden=\"true\">", b.name("art"))
	switch rand.IntN(3) {
	case 0:
		for range between(4, 8) {
			fmt.Fprintf(&out, "<circle cx=\"%d\" cy=\"%d\" r=\"%d\" opacity=\".%d\"/>", between(30, 290), between(30, 170), between(14, 62), between(2, 7))
		}
	case 1:
		x := 0
		for x < 320 {
			width := between(16, 48)
			height := between(40, 180)
			fmt.Fprintf(&out, "<rect x=\"%d\" y=\"%d\" width=\"%d\" height=\"%d\" opacity=\".%d\"/>", x, 200-height, width-4, height, between(3, 8))
			x += width
		}
	default:
		for i := range between(3, 5) {
			y := 50 + i*30
			fmt.Fprintf(&out, "<path d=\"M0 %d C %d %d %d %d 320 %d V200 H0Z\" opacity=\".%d\"/>", y+between(0, 20), between(60, 120), y-between(10, 50), between(180, 260), y+between(10, 50), y, between(2, 4))
		}
	}
	return out.String() + "</svg>"
}

func (b *builder) style() string {
	hue := rand.IntN(360)
	ground, surface, ink, soft, accent := fmt.Sprintf("hsl(%d %d%% 97%%)", hue, between(8, 40)), "#fff", fmt.Sprintf("hsl(%d 18%% 14%%)", hue), fmt.Sprintf("hsl(%d 9%% 36%%)", hue), fmt.Sprintf("hsl(%d %d%% 28%%)", (hue+between(0, 60))%360, between(40, 75))
	if rand.IntN(4) == 0 {
		ground, surface, ink, soft, accent = fmt.Sprintf("hsl(%d %d%% 9%%)", hue, between(8, 22)), fmt.Sprintf("hsl(%d 14%% 14%%)", hue), fmt.Sprintf("hsl(%d 14%% 93%%)", hue), fmt.Sprintf("hsl(%d 9%% 70%%)", hue), fmt.Sprintf("hsl(%d %d%% 72%%)", (hue+between(0, 60))%360, between(40, 75))
	}
	c := func(part string) string { return "." + b.name(part) }
	width, radius, gap := between(46, 68)*16, between(0, 9)*2, between(14, 28)
	columns := fmt.Sprintf("repeat(auto-fit,minmax(min(100%%,%dpx),1fr))", between(210, 300))
	card := fmt.Sprintf("background:%s;border-radius:%dpx;padding:%dpx", surface, radius, between(16, 26))
	if rand.IntN(3) == 0 {
		columns, card = "1fr", fmt.Sprintf("border-top:1px solid %s;padding:%dpx 0", soft, between(10, 18))
	}
	hero := "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));align-items:center"
	if rand.IntN(3) == 0 {
		hero = "text-align:center"
	}
	rules := []string{
		"*{box-sizing:border-box}",
		fmt.Sprintf("body{margin:0;background:%s;color:%s;font:%dpx/1.%d %s}", ground, ink, between(16, 18), between(5, 7), pick(fonts)),
		fmt.Sprintf("header,main,footer{max-width:%dpx;margin:0 auto;padding:%dpx 20px}", width, between(16, 26)),
		fmt.Sprintf("%s{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px}", c("top")),
		fmt.Sprintf("%s{font-weight:%d;color:%s;text-decoration:none}", c("brand"), pick([]int{600, 700, 800}), ink),
		fmt.Sprintf("a{color:%s}nav a{margin-left:14px}nav a:first-child{margin-left:0}", accent),
		fmt.Sprintf("%s{%s;gap:%dpx;padding:%dpx 0}", c("hero"), hero, gap*2, between(24, 64)),
		fmt.Sprintf("h1,h2,h3{font-family:%s;line-height:1.2;margin:0 0 .5em}h1{font-size:clamp(28px,5vw,%dpx)}h2{font-size:%dpx;margin-top:1.4em}h3{font-size:%dpx}", pick(fonts), between(38, 56), between(22, 30), between(17, 21)),
		fmt.Sprintf("p,li{color:%s;margin:0 0 .6em}", soft),
		fmt.Sprintf("%s{display:grid;grid-template-columns:%s;gap:%dpx}", c("grid"), columns, gap),
		fmt.Sprintf("%s{%s}", c("card"), card),
		fmt.Sprintf("%s{font-size:14px;color:%s}", c("foot"), soft),
	}
	if _, drawn := b.class["art"]; drawn {
		rules = append(rules, fmt.Sprintf("%s{width:100%%;max-width:%dpx;fill:%s;border-radius:%dpx}", c("art"), between(320, 460), accent, radius))
	}
	return strings.Join(rules, "\n") + "\n"
}

var fonts = []string{"system-ui,sans-serif", "Georgia,serif", "Verdana,sans-serif", "'Trebuchet MS',sans-serif", "'Segoe UI',Roboto,Arial,sans-serif", "Cambria,Georgia,serif", "Tahoma,Arial,sans-serif", "'Palatino Linotype',Palatino,serif"}

var (
	nameHeads = []string{"site", "page", "main", "block", "box", "view", "part", "row", "area", "item", "home", "base", "wrap", "ui", "c", "l", "p"}
	nameTails = []string{"top", "head", "one", "two", "list", "body", "text", "info", "inner", "lead", "set", "unit", "line", "cell", "side", "area", "flow", "group", "note", "end"}
)
