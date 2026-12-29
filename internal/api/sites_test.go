package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/divezh/netlane-server/internal/decoy"
	"github.com/divezh/netlane-server/internal/store"
)

const ownPage = `<!doctype html><html><head><title>Мастерская</title></head><body><script>alert(1)</script></body></html>`

func pageBody(html string) string {
	data, _ := json.Marshal(map[string]string{"html": html})
	return string(data)
}

func TestMainSiteIsSetFromThePanel(t *testing.T) {
	f := newPanelFixture(t)
	if status, out := f.client.call("GET", "/api/v1/sites/main", "", ""); status != 409 || out["error"] != "site_not_served" {
		t.Fatal(status, out)
	}
	f.hub.Site = decoy.New("")
	if status, out := f.client.call("PUT", "/api/v1/sites/main", pageBody(ownPage), ""); status != 403 {
		t.Fatal("without the CSRF token", status, out)
	}
	if status, out := f.client.call("PUT", "/api/v1/sites/main", pageBody("just text"), f.csrf); status != 400 || out["error"] != "invalid_site_page" {
		t.Fatal(status, out)
	}
	if status, out := f.client.call("PUT", "/api/v1/sites/main", pageBody(ownPage), f.csrf); status != 200 || out["state"] != "applied" || out["html"] != ownPage {
		t.Fatal(status, out)
	}
	if f.hub.Site.State() != decoy.Hash(ownPage) {
		t.Fatal("main does not show the page")
	}
	if status, out := f.client.call("PUT", "/api/v1/sites/main", pageBody(""), f.csrf); status != 200 || out["html"] != "" || f.hub.Site.State() != decoy.Standard {
		t.Fatal(status, out)
	}
	// The largest allowed page passes although JSON makes it longer.
	big := "<html>" + strings.Repeat("<", decoy.MaxPage-6)
	if status, out := f.client.call("PUT", "/api/v1/sites/main", pageBody(big), f.csrf); status != 200 {
		t.Fatal(status, out["error"])
	}
}

func TestNodeSiteStates(t *testing.T) {
	f := newPanelFixture(t)
	n := f.addNode(t, "Berlin", time.Now())
	path := "/api/v1/sites/" + n.ID
	if status, out := f.client.call("PUT", path, pageBody(ownPage), f.csrf); status != 200 || out["state"] != "unsupported" {
		t.Fatal("a node before 0.9.1:", status, out)
	}
	report := func(site string) {
		if err := f.db.RecordNodeReport(context.Background(), n.ID, store.NodeReport{Site: site}, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	report(decoy.Standard)
	if _, out := f.client.call("GET", path, "", ""); out["state"] != "waiting" {
		t.Fatal(out)
	}
	report(decoy.Hash(ownPage))
	if _, out := f.client.call("GET", path, "", ""); out["state"] != "applied" {
		t.Fatal(out)
	}
	if status, _ := f.client.call("PUT", "/api/v1/sites/unknown", pageBody(ownPage), f.csrf); status != 404 {
		t.Fatal(status)
	}
	// A deleted node takes its page along.
	if err := f.db.DeleteNode(context.Background(), "admin", n.ID); err != nil {
		t.Fatal(err)
	}
	if page, err := f.db.Site(context.Background(), n.ID); err != nil || page.HTML != "" {
		t.Fatal(page, err)
	}
}

// A page from anywhere is shown on the panel's address: it must not get the panel's origin or scripts.
func TestPreviewIsIsolated(t *testing.T) {
	f := newPanelFixture(t)
	status, out := f.client.call("POST", "/api/v1/site-preview", pageBody(ownPage), f.csrf)
	id, _ := out["id"].(string)
	if status != 200 || id == "" {
		t.Fatal(status, out)
	}
	resp, err := f.client.http.Get(f.client.base + "/api/v1/site-preview/" + id)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	policy := resp.Header.Get("Content-Security-Policy")
	if resp.StatusCode != 200 || string(body) != ownPage || !strings.HasPrefix(policy, "sandbox; default-src 'none'") || strings.Contains(policy, "allow-") || strings.Contains(policy, "script-src") {
		t.Fatal(resp.StatusCode, policy)
	}
	stranger, err := http.Get(f.client.base + "/api/v1/site-preview/" + id)
	if err != nil {
		t.Fatal(err)
	}
	stranger.Body.Close()
	if stranger.StatusCode != 401 {
		t.Fatal("without a session:", stranger.StatusCode)
	}
	for range keptPreviews {
		f.client.call("POST", "/api/v1/site-preview", pageBody(ownPage), f.csrf)
	}
	if status, _ := f.client.call("GET", "/api/v1/site-preview/"+id, "", ""); status != 404 {
		t.Fatal("old previews are kept:", status)
	}
}

func TestGenerateSite(t *testing.T) {
	f := newPanelFixture(t)
	status, out := f.client.call("POST", "/api/v1/site-generator", `{"title":"Моя пекарня","topic":"bakery","lang":"ru"}`, f.csrf)
	html, _ := out["html"].(string)
	if status != 200 || decoy.ValidatePage(html) != nil || !strings.Contains(html, "Моя пекарня") {
		t.Fatal(status, out)
	}
	for _, bad := range []string{`{"topic":"bank"}`, `{"title":"` + strings.Repeat("я", 61) + `"}`, `{"title":"a\nb"}`} {
		if status, out := f.client.call("POST", "/api/v1/site-generator", bad, f.csrf); status != 400 {
			t.Fatal(bad, status, out)
		}
	}
}

// A node of an earlier version sends no page state: it must get none, or it would be answered at once
// on every sync.
func TestOldNodeGetsNoSite(t *testing.T) {
	f := newSyncFixture(t)
	id, token := f.join(t)
	if _, err := f.db.SetSite(context.Background(), "admin", id, ownPage, f.now); err != nil {
		t.Fatal(err)
	}
	sync := func(report string) map[string]any {
		status, _, body := f.do(t, "POST", "/"+testPrefix+"/node/sync", token, report)
		var out map[string]any
		if json.Unmarshal(body, &out) != nil || status != 200 {
			t.Fatal(status, string(body))
		}
		return out
	}
	if out := sync(`{"revision":-1}`); out["site"] != nil {
		t.Fatal("old node:", out)
	}
	if out := sync(`{"revision":-1,"site":"` + decoy.Standard + `"}`); out["site"].(map[string]any)["html"] != ownPage {
		t.Fatal("new node:", out)
	}
	if out := sync(`{"revision":-1,"site":"` + decoy.Hash(ownPage) + `"}`); out["site"] != nil {
		t.Fatal("up to date node:", out)
	}
}
