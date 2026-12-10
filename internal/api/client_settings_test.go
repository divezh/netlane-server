package api

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	"github.com/divezh/netlane-server/internal/store"
)

func TestClientSettingsSubscription(t *testing.T) {
	f := newSyncFixture(t)
	ctx := context.Background()
	original, err := f.db.ClientSettings(ctx)
	if err != nil || original.Version != 1 || original.Revision != 0 {
		t.Fatal("initial settings", original, err)
	}
	original.DNSServers = []string{"1.1.1.1", "tls://8.8.8.8"}
	original.RuleSets = []store.SharedRuleSet{{ID: "work", Name: "Рабочие", Routing: store.SharedRouting{
		Mode: "selective", Destinations: []string{"example.com", "203.0.113.0/24"},
		Applications: []store.SharedAppRule{{Name: "telegram.exe", Action: "vpn"}},
	}}}
	saved, err := f.db.SaveClientSettings(ctx, "admin", original)
	if err != nil || saved.Revision != 1 {
		t.Fatal("save", err)
	}
	if _, err = f.db.SaveClientSettings(ctx, "admin", original); !errors.Is(err, store.ErrSettingsConflict) {
		t.Fatal("stale save accepted", err)
	}
	user := f.appliedUser(t, "alice", store.Policy{Enabled: true})
	token, err := f.db.Subscription(ctx, "admin", user.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	status, _, body := f.do(t, "GET", "/"+testPrefix+"/sub/"+token, "", "")
	var feed struct {
		Settings store.ClientSettings `json:"client_settings"`
	}
	if status != 200 || json.Unmarshal(body, &feed) != nil || feed.Settings.Revision != 1 || len(feed.Settings.RuleSets) != 1 || len(feed.Settings.DNSServers) != 2 {
		t.Fatal("subscription settings missing", status, string(body))
	}
	for _, dns := range []string{"192.168.1.1", "tls://127.0.0.1", "https://10.0.0.1/dns-query", "https://dns.example.com:0/dns-query"} {
		bad := saved
		bad.DNSServers = []string{dns}
		if _, err = f.db.SaveClientSettings(ctx, "admin", bad); !errors.Is(err, store.ErrClientSettings) {
			t.Fatal("invalid DNS accepted", dns, err)
		}
	}
	if _, err = f.db.UpdatePolicy(ctx, "admin", user.ID, 1, store.Policy{Enabled: false}); err != nil {
		t.Fatal(err)
	}
	if err = f.db.MarkApplied(ctx, "admin", user.ID, 2); err != nil {
		t.Fatal(err)
	}
	_, _, body = f.do(t, "GET", "/"+testPrefix+"/sub/"+token, "", "")
	if strings.Contains(string(body), "client_settings") {
		t.Fatal("disabled user received settings")
	}
}

// Networks every client keeps out of its tunnel: an office behind L2TP or another VPN.
func TestClientSettingsBypassNetworks(t *testing.T) {
	f := newSyncFixture(t)
	ctx := context.Background()
	settings, err := f.db.ClientSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.BypassNetworks = []string{" 198.51.100.7/24 ", "203.0.113.5", "10.0.0.0/8"}
	saved, err := f.db.SaveClientSettings(ctx, "admin", settings)
	if err != nil {
		t.Fatal("save", err)
	}
	if strings.Join(saved.BypassNetworks, " ") != "198.51.100.0/24 203.0.113.5/32 10.0.0.0/8" {
		t.Fatal("networks are not canonical", saved.BypassNetworks)
	}
	user := f.appliedUser(t, "alice", store.Policy{Enabled: true})
	token, err := f.db.Subscription(ctx, "admin", user.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	_, _, body := f.do(t, "GET", "/"+testPrefix+"/sub/"+token, "", "")
	var feed struct {
		Settings store.ClientSettings `json:"client_settings"`
	}
	if json.Unmarshal(body, &feed) != nil || len(feed.Settings.BypassNetworks) != 3 {
		t.Fatal("subscription lacks bypass networks", string(body))
	}
	for _, bad := range [][]string{{"0.0.0.0/0"}, {"1.0.0.0/7"}, {"2001:db8::/32"}, {"example.com"}, {"10.0.0.1/33"}, {"10.0.0.0/8", "10.1.2.3/8"}} {
		attempt := saved
		attempt.BypassNetworks = bad
		if _, err = f.db.SaveClientSettings(ctx, "admin", attempt); !errors.Is(err, store.ErrClientSettings) {
			t.Fatal("invalid bypass networks accepted", bad, err)
		}
	}
	attempt := saved
	attempt.BypassNetworks = make([]string, store.MaxBypassNetworks+1)
	for i := range attempt.BypassNetworks {
		attempt.BypassNetworks[i] = "203.0." + strconv.Itoa(i) + ".0/24"
	}
	if _, err = f.db.SaveClientSettings(ctx, "admin", attempt); !errors.Is(err, store.ErrClientSettings) {
		t.Fatal("too many bypass networks accepted", err)
	}
	attempt.BypassNetworks = nil
	if cleared, err := f.db.SaveClientSettings(ctx, "admin", attempt); err != nil || cleared.BypassNetworks == nil || len(cleared.BypassNetworks) != 0 {
		t.Fatal("cleared list must be stored as empty", cleared.BypassNetworks, err)
	}
}

// Sites and programs through a given server: routes reach a user only for servers of the user's group.
func TestClientSettingsServerRoutes(t *testing.T) {
	f := newSyncFixture(t)
	ctx := context.Background()
	bob := f.appliedUser(t, "bob", store.Policy{Enabled: true})
	allowedID, allowedToken := f.join(t)
	deniedID, deniedToken := f.join(t)
	f.sync(t, allowedToken, 0, nil)
	f.sync(t, deniedToken, 0, nil)
	work, err := f.db.CreateGroup(ctx, "Работа", []string{allowedID}, f.now)
	if err != nil {
		t.Fatal(err)
	}
	if err = f.db.SetUserGroup(ctx, bob.ID, work.ID); err != nil {
		t.Fatal(err)
	}
	settings, err := f.db.ClientSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.ServerRoutes = []store.ServerRoute{
		{Server: "main", Destinations: []string{" Example.COM ", "*.example.org"}},
		{Server: allowedID, Destinations: []string{"203.0.113.0/24"}, Applications: []string{"Telegram.exe"}, MacApplications: []string{" Telegram ", "Google Chrome"}},
		{Server: deniedID, Destinations: []string{"denied.example"}},
	}
	saved, err := f.db.SaveClientSettings(ctx, "admin", settings)
	if err != nil {
		t.Fatal("save", err)
	}
	if saved.ServerRoutes[0].Destinations[0] != "example.com" || saved.ServerRoutes[2].Applications == nil || saved.ServerRoutes[2].MacApplications == nil ||
		saved.ServerRoutes[1].MacApplications[0] != "Telegram" {
		t.Fatal("routes are not canonical", saved.ServerRoutes)
	}
	token, err := f.db.Subscription(ctx, "admin", bob.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	_, _, body := f.do(t, "GET", "/"+testPrefix+"/sub/"+token, "", "")
	var feed struct {
		Settings store.ClientSettings `json:"client_settings"`
	}
	if json.Unmarshal(body, &feed) != nil || len(feed.Settings.ServerRoutes) != 2 || feed.Settings.ServerRoutes[1].Server != allowedID {
		t.Fatal("feed must carry routes for main and the allowed node only", string(body))
	}
	if strings.Contains(string(body), "denied.example") {
		t.Fatal("a route to a server outside the group leaked", string(body))
	}
	for _, bad := range [][]store.ServerRoute{
		{{Server: "nope", Destinations: []string{"example.com"}}},
		{{Server: "main"}},
		{{Server: "main", Destinations: []string{"example.com"}}, {Server: "main", Destinations: []string{"example.net"}}},
		{{Server: "main", Destinations: []string{"2001:db8::/32"}}},
		{{Server: "main", Applications: []string{"C:\\Apps\\telegram.exe"}}},
		{{Server: "main", Destinations: []string{"example.com", "EXAMPLE.com"}}},
		{{Server: "main", MacApplications: []string{"/Applications/Telegram.app"}}},
		{{Server: "main", MacApplications: []string{"Telegram", "telegram"}}},
		{{Server: "main", MacApplications: []string{"bad\nname"}}},
	} {
		attempt := saved
		attempt.ServerRoutes = bad
		if _, err = f.db.SaveClientSettings(ctx, "admin", attempt); !errors.Is(err, store.ErrClientSettings) {
			t.Fatal("invalid server routes accepted", bad, err)
		}
	}
	macOnly := saved
	macOnly.ServerRoutes = []store.ServerRoute{{Server: "main", MacApplications: []string{"Telegram"}}}
	stored, err := f.db.SaveClientSettings(ctx, "admin", macOnly)
	if err != nil || stored.ServerRoutes[0].Destinations == nil || stored.ServerRoutes[0].Applications == nil {
		t.Fatal("a route with macOS programs only is valid", err)
	}
	attempt := stored
	attempt.ServerRoutes = nil
	if cleared, err := f.db.SaveClientSettings(ctx, "admin", attempt); err != nil || cleared.ServerRoutes == nil || len(cleared.ServerRoutes) != 0 {
		t.Fatal("cleared routes must be stored as empty", err)
	}
}
