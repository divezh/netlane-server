package decoy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func get(t *testing.T, h http.Handler, method, path string) (*http.Response, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	res := rec.Result()
	body, _ := io.ReadAll(res.Body)
	return res, string(body)
}

func TestBuiltInSiteLooksLikeAnOrdinaryWebsite(t *testing.T) {
	h := New("")
	res, body := get(t, h, "GET", "/")
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/html") || !strings.Contains(body, "<title>") {
		t.Fatalf("index: %d %q", res.StatusCode, res.Header.Get("Content-Type"))
	}
	if res.Header.Get("Server") != "nginx" {
		t.Fatalf("server header: %q", res.Header.Get("Server"))
	}
	for _, word := range []string{"VPN", "TrustTunnel", "proxy", "Proxy"} {
		if strings.Contains(body, word) {
			t.Fatalf("decoy page mentions %q", word)
		}
	}
	if res, _ := get(t, h, "GET", "/robots.txt"); res.StatusCode != 200 {
		t.Fatalf("robots.txt: %d", res.StatusCode)
	}
	res, body = get(t, h, "GET", "/no-such-page")
	if res.StatusCode != 404 || !strings.Contains(body, "404") {
		t.Fatalf("missing page: %d", res.StatusCode)
	}
	if res, _ := get(t, h, "POST", "/"); res.StatusCode != 405 || res.Header.Get("Allow") != "GET, HEAD" {
		t.Fatalf("POST: %d %q", res.StatusCode, res.Header.Get("Allow"))
	}
	if res, _ := get(t, h, "GET", "/../../etc/passwd"); res.StatusCode != 404 && res.StatusCode != 301 {
		t.Fatalf("path escape: %d", res.StatusCode)
	}
}

func TestOwnSiteDirectoryReplacesTheBuiltInOne(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html><title>Мой сайт</title></html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, body := get(t, New(dir), "GET", "/"); !strings.Contains(body, "Мой сайт") {
		t.Fatalf("own site not served: %q", body)
	}
	if _, body := get(t, New(filepath.Join(dir, "missing")), "GET", "/"); !strings.Contains(body, "<title>") {
		t.Fatal("a missing directory must fall back to the built-in site")
	}
}

const samplePage = "<!doctype html><html><head><title>Своя страница</title></head><body>ok</body></html>"

func TestPageSetInThePanelReplacesTheSite(t *testing.T) {
	s := New("")
	if s.State() != Standard {
		t.Fatalf("state: %q", s.State())
	}
	if err := s.Set(samplePage, time.Unix(1700000000, 0)); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/", "/index.html"} {
		res, body := get(t, s, "GET", path)
		if res.StatusCode != 200 || body != samplePage || res.Header.Get("Content-Type") != "text/html; charset=utf-8" || res.Header.Get("Server") != "nginx" || res.Header.Get("Last-Modified") == "" || res.Header.Get("ETag") == "" {
			t.Fatalf("%s: %d %q %v", path, res.StatusCode, body, res.Header)
		}
	}
	// Nothing of the built-in site may be left: its pages would give the server away.
	for _, path := range []string{"/about.html", "/style.css", "/robots.txt", "/nope", "/../../etc/passwd"} {
		if res, body := get(t, s, "GET", path); res.StatusCode != 404 || !strings.Contains(body, "<hr><center>nginx</center>") {
			t.Fatalf("%s: %d %q", path, res.StatusCode, body)
		}
	}
	if res, _ := get(t, s, "POST", "/"); res.StatusCode != 405 {
		t.Fatalf("POST: %d", res.StatusCode)
	}
	if res, body := get(t, s, "HEAD", "/nope"); res.StatusCode != 404 || body != "" {
		t.Fatalf("HEAD: %d %q", res.StatusCode, body)
	}
	if err := s.Set("", time.Now()); err != nil || s.State() != Standard {
		t.Fatalf("reset: %v %q", err, s.State())
	}
	if res, _ := get(t, s, "GET", "/about.html"); res.StatusCode != 200 {
		t.Fatalf("standard site after reset: %d", res.StatusCode)
	}
}

func TestPageSurvivesARestartOfTheNode(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "site-page.html")
	s := Open("", file)
	if err := s.Set(samplePage, time.Now()); err != nil {
		t.Fatal(err)
	}
	again := Open("", file)
	if again.State() != Hash(samplePage) {
		t.Fatalf("state after restart: %q", again.State())
	}
	if err := again.Set("", time.Now()); err != nil {
		t.Fatal(err)
	}
	if Open("", file).State() != Standard {
		t.Fatal("the page came back after a reset")
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Fatalf("files left: %v", left)
	}
}

func TestInvalidPagesAreRefused(t *testing.T) {
	for name, page := range map[string]string{"text": "hello", "not utf-8": "<html>\xff</html>", "nul": "<html>\x00", "too large": "<html>" + strings.Repeat("a", MaxPage)} {
		if err := New("").Set(page, time.Now()); err == nil {
			t.Fatalf("%s accepted", name)
		}
	}
}

func TestGeneratedPages(t *testing.T) {
	seen := map[string]bool{}
	for _, lang := range []string{"ru", "en"} {
		for _, topic := range topics {
			for range 40 {
				page, err := Generate(Options{Lang: lang, Topic: topic})
				if err != nil {
					t.Fatal(err)
				}
				if ValidatePage(page) != nil || seen[page] {
					t.Fatalf("%s/%s: invalid or repeated page", lang, topic)
				}
				seen[page] = true
				low := strings.ToLower(page)
				for _, word := range []string{"vpn", "netlane", "trusttunnel", "proxy", "<script", "http://", "https://", "%!"} {
					if strings.Contains(low, word) {
						t.Fatalf("%s/%s mentions %q", lang, topic, word)
					}
				}
			}
		}
	}
	page, err := Generate(Options{Title: `<b>"Мой" & сайт</b>`})
	if err != nil || strings.Contains(page, "<b>") || !strings.Contains(page, "&lt;b&gt;") {
		t.Fatalf("title is not escaped: %v", err)
	}
	for _, bad := range []Options{{Topic: "bank"}, {Lang: "de"}} {
		if _, err := Generate(bad); err == nil {
			t.Fatalf("%+v accepted", bad)
		}
	}
}
