package api

import (
	"database/sql"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/divezh/netlane-server/internal/decoy"
	"github.com/divezh/netlane-server/internal/security"
	"github.com/divezh/netlane-server/internal/store"
)

// siteBody is the largest request with a page: JSON may escape a character into six bytes.
const siteBody = 6*decoy.MaxPage + 1024

type sitePreview struct {
	id, html string
}

// keptPreviews: the editor needs one, a few more cover several open tabs.
const keptPreviews = 6

type siteView struct {
	// HTML is empty while the location shows the standard site.
	HTML      string `json:"html"`
	UpdatedAt string `json:"updated_at"`
	// State: applied, waiting (the node has not taken it yet) or unsupported (the node is too old).
	State string `json:"state"`
}

// siteLocation is the node of a request, or nil for main; false when an answer was already sent.
func (s *Server) siteLocation(w http.ResponseWriter, r *http.Request) (*store.Node, bool) {
	location := r.PathValue("location")
	if location == store.MainLocation {
		if s.hub.Site == nil {
			problem(w, 409, "site_not_served")
			return nil, false
		}
		return nil, true
	}
	nodes, err := s.db.ListNodes(r.Context())
	if err != nil {
		problem(w, 500, "storage_error")
		return nil, false
	}
	for i := range nodes {
		if nodes[i].ID == location {
			return &nodes[i], true
		}
	}
	problem(w, 404, "node_not_found")
	return nil, false
}

func (s *Server) siteView(node *store.Node, page store.SitePage) siteView {
	view := siteView{HTML: page.HTML, UpdatedAt: page.UpdatedAt, State: "applied"}
	shown := ""
	if node == nil {
		shown = s.hub.Site.State()
	} else {
		shown = node.Site
	}
	switch {
	case shown == "":
		view.State = "unsupported"
	case shown != decoy.Hash(page.HTML):
		view.State = "waiting"
	}
	return view
}

func (s *Server) getSite(w http.ResponseWriter, r *http.Request) {
	node, ok := s.siteLocation(w, r)
	if !ok {
		return
	}
	page, err := s.db.Site(r.Context(), r.PathValue("location"))
	if err != nil {
		problem(w, 500, "storage_error")
		return
	}
	respond(w, 200, s.siteView(node, page))
}

// putSite sets the page of main or a node; an empty html returns it to the standard site.
func (s *Server) putSite(w http.ResponseWriter, r *http.Request) {
	var input struct {
		HTML string `json:"html"`
	}
	if !decodeLimit(w, r, &input, siteBody) {
		return
	}
	if input.HTML != "" && decoy.ValidatePage(input.HTML) != nil {
		problem(w, 400, "invalid_site_page")
		return
	}
	node, ok := s.siteLocation(w, r)
	if !ok {
		return
	}
	now := time.Now()
	// One change at a time: what main shows must be what the database holds.
	s.siteMu.Lock()
	defer s.siteMu.Unlock()
	page, err := s.db.SetSite(r.Context(), s.cfg.Admin, r.PathValue("location"), input.HTML, now)
	if errors.Is(err, sql.ErrNoRows) {
		problem(w, 404, "node_not_found")
		return
	}
	if err != nil {
		problem(w, 500, "storage_error")
		return
	}
	if node == nil {
		if err = s.hub.Site.Set(input.HTML, now); err != nil {
			problem(w, 500, "storage_error")
			return
		}
	} else {
		s.hub.Notify()
	}
	respond(w, 200, s.siteView(node, page))
}

func (s *Server) generateSite(w http.ResponseWriter, r *http.Request) {
	var input decoy.Options
	if !decode(w, r, &input) {
		return
	}
	input.Title = strings.TrimSpace(input.Title)
	if utf8.RuneCountInString(input.Title) > 60 || strings.ContainsFunc(input.Title, unicode.IsControl) {
		problem(w, 400, "invalid_site_options")
		return
	}
	html, err := decoy.Generate(input)
	if err != nil {
		problem(w, 400, "invalid_site_options")
		return
	}
	respond(w, 200, map[string]string{"html": html})
}

// previewSite keeps a page in memory so that the editor can show it from a URL with a policy of its
// own: inside the panel's page its styles would be blocked, and its scripts must never run there.
func (s *Server) previewSite(w http.ResponseWriter, r *http.Request) {
	var input struct {
		HTML string `json:"html"`
	}
	if !decodeLimit(w, r, &input, siteBody) {
		return
	}
	if decoy.ValidatePage(input.HTML) != nil {
		problem(w, 400, "invalid_site_page")
		return
	}
	preview := sitePreview{id: security.Token(16), html: input.HTML}
	s.mu.Lock()
	s.previews = append(s.previews, preview)
	if extra := len(s.previews) - keptPreviews; extra > 0 {
		s.previews = append([]sitePreview(nil), s.previews[extra:]...)
	}
	s.mu.Unlock()
	respond(w, 200, map[string]string{"id": preview.id})
}

func (s *Server) showPreview(w http.ResponseWriter, r *http.Request) {
	html := ""
	s.mu.Lock()
	for _, p := range s.previews {
		if p.id == r.PathValue("id") {
			html = p.html
		}
	}
	s.mu.Unlock()
	if html == "" {
		problem(w, 404, "not_found")
		return
	}
	// The page may come from anywhere: sandbox gives it an origin of its own and no scripts.
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	io.WriteString(w, html)
}
