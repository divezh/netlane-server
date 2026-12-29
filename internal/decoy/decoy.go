// Package decoy serves the ordinary website the VPN endpoint shows to visitors and probes
// that come without VPN credentials (the endpoint's reverse_proxy points here).
package decoy

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"
	"unicode/utf8"

	webassets "github.com/divezh/netlane-server"
)

// MaxPage is the largest page the owner may set in the panel.
const MaxPage = 512 << 10

// Standard is the state of a server without a page of its own.
const Standard = "standard"

// ErrInvalidPage: the page is empty, too large, not UTF-8 or not an HTML document.
var ErrInvalidPage = errors.New("not an HTML page")

// ValidatePage accepts a complete UTF-8 HTML document up to MaxPage.
func ValidatePage(html string) error {
	start := strings.ToLower(html[:min(len(html), 4096)])
	if len(html) > MaxPage || !utf8.ValidString(html) || strings.ContainsRune(html, 0) || !(strings.Contains(start, "<!doctype html") || strings.Contains(start, "<html")) {
		return ErrInvalidPage
	}
	return nil
}

// Hash identifies a page: main and a node compare it to know whether the node has the page. An empty
// page is Standard.
func Hash(html string) string {
	if html == "" {
		return Standard
	}
	sum := sha256.Sum256([]byte(html))
	return hex.EncodeToString(sum[:16])
}

type page struct {
	html []byte
	hash string
	at   time.Time
}

// Site is the website of one server: the page set in the panel or, without one, the directory of
// the owner's own site, or the built-in site. The page may change while the server runs.
type Site struct {
	standard http.Handler
	current  atomic.Pointer[page]
	file     string
}

// New serves dir when it holds an index.html (the owner's own site), otherwise the built-in site,
// until a page is set.
func New(dir string) *Site { return &Site{standard: standard(dir)} }

// Open is New with the page kept in file, so a node shows it before it reaches main again.
func Open(dir, file string) *Site {
	s := New(dir)
	s.file = file
	info, err := os.Stat(file)
	if err != nil {
		return s
	}
	if data, err := os.ReadFile(file); err == nil && ValidatePage(string(data)) == nil {
		s.current.Store(&page{html: data, hash: Hash(string(data)), at: info.ModTime()})
	}
	return s
}

// State is the Hash of the page shown now.
func (s *Site) State() string {
	if p := s.current.Load(); p != nil {
		return p.hash
	}
	return Standard
}

// Set shows html from now on; an empty html returns to the standard site.
func (s *Site) Set(html string, at time.Time) error {
	if html == "" {
		if s.file != "" {
			if err := os.Remove(s.file); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
		}
		s.current.Store(nil)
		return nil
	}
	if err := ValidatePage(html); err != nil {
		return err
	}
	if s.file != "" {
		if err := writeFile(s.file, html); err != nil {
			return err
		}
	}
	s.current.Store(&page{html: []byte(html), hash: Hash(html), at: at})
	return nil
}

func writeFile(name, content string) error {
	f, err := os.CreateTemp(filepath.Dir(name), ".site-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if _, err = f.WriteString(content); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), name)
}

func (s *Site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := s.current.Load()
	if p == nil {
		s.standard.ServeHTTP(w, r)
		return
	}
	// A page of its own answers like a default nginx with a single index.html: no pages of the
	// built-in site may show through.
	w.Header().Set("Server", "nginx")
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		nginxError(w, r, http.StatusMethodNotAllowed, "405 Not Allowed")
		return
	}
	if r.URL.Path != "/" && r.URL.Path != "/index.html" {
		nginxError(w, r, http.StatusNotFound, "404 Not Found")
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("ETag", fmt.Sprintf(`"%x-%x"`, p.at.Unix(), len(p.html)))
	http.ServeContent(w, r, "index.html", p.at, bytes.NewReader(p.html))
}

func nginxError(w http.ResponseWriter, r *http.Request, status int, text string) {
	w.Header().Set("Content-Type", "text/html")
	w.WriteHeader(status)
	if r.Method != http.MethodHead {
		fmt.Fprintf(w, "<html>\r\n<head><title>%s</title></head>\r\n<body>\r\n<center><h1>%s</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n", text, text)
	}
}

// standard answers like a plain static nginx site: GET and HEAD only, a 404 page.
func standard(dir string) http.Handler {
	site := webassets.Decoy()
	if dir != "" {
		if info, err := os.Stat(path.Join(dir, "index.html")); err == nil && !info.IsDir() {
			site = os.DirFS(dir)
		}
	}
	notFound, _ := fs.ReadFile(site, "404.html")
	files := http.FileServer(http.FS(site))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Server", "nginx")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "405 Not Allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		if info, err := fs.Stat(site, name); err != nil || info.IsDir() || name == "404.html" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusNotFound)
			if r.Method == http.MethodGet {
				w.Write(notFound)
			}
			return
		}
		files.ServeHTTP(w, r)
	})
}
