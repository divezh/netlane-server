package store

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
)

var ErrClientSettings = errors.New("invalid client settings")
var ErrSettingsConflict = errors.New("client settings revision conflict")

type SharedAppRule struct {
	Name   string `json:"Name"`
	Action string `json:"Action"`
}
type SharedRouting struct {
	Mode         string          `json:"Mode"`
	Destinations []string        `json:"Destinations"`
	Applications []SharedAppRule `json:"Applications"`
}
type SharedRuleSet struct {
	ID      string        `json:"id"`
	Name    string        `json:"name"`
	Routing SharedRouting `json:"routing"`
}
type ClientSettings struct {
	Version    int             `json:"version"`
	Revision   int64           `json:"revision"`
	DNSServers []string        `json:"dns_servers"`
	RuleSets   []SharedRuleSet `json:"rule_sets"`
	// BypassNetworks never enter the Netlane tunnel on clients: an office or another VPN keeps them.
	BypassNetworks []string `json:"bypass_networks"`
	// ServerRoutes send chosen sites and programs through a given server ("main" or a node), whatever
	// server the user connects to: the client keeps a second tunnel to that server for them.
	ServerRoutes []ServerRoute `json:"server_routes"`
}

// ServerRoute is one server's share of the traffic.
type ServerRoute struct {
	Server       string   `json:"server"`
	Destinations []string `json:"destinations"`
	Applications []string `json:"applications"`
	// MacApplications are macOS process names as Activity Monitor shows them («Telegram»).
	MacApplications []string `json:"macos_applications"`
}

const (
	MaxServerRoutes      = 10
	MaxRouteDestinations = 256
	MaxRouteApplications = 100
)

// canonicalDestination accepts a domain (optionally *.), an IPv4 address or an IPv4 network, as
// the rule sets do, and returns it lowercased; "" when invalid.
func canonicalDestination(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if len(value) > 260 {
		return ""
	}
	if ip, err := netip.ParseAddr(value); err == nil {
		if !ip.Is4() {
			return ""
		}
		return value
	}
	if prefix, err := netip.ParsePrefix(value); err == nil {
		if !prefix.Addr().Is4() {
			return ""
		}
		return value
	}
	domain := strings.TrimPrefix(value, "*.")
	if len(domain) > 253 || !sharedDomain.MatchString(domain) || strings.Trim(domain, "0123456789.") == "" {
		return ""
	}
	for _, label := range strings.Split(domain, ".") {
		if len(label) > 63 {
			return ""
		}
	}
	return value
}

// validProcessName is a bare program file name such as "telegram.exe"; on macOS the client drops ".exe".
// validMacProcessName accepts a macOS executable name: no path, no control characters.
func validMacProcessName(name string) bool {
	return name != "" && len(name) <= 255 && name != "." && name != ".." && !strings.Contains(name, "/") &&
		strings.IndexFunc(name, unicode.IsControl) < 0
}

func validProcessName(name string) bool {
	lower := strings.ToLower(name)
	return len(name) >= 5 && len(name) <= 255 && strings.HasSuffix(lower, ".exe") && !strings.ContainsAny(name, "\\/:*?\"<>|") && strings.IndexFunc(name, unicode.IsControl) < 0
}

// MaxBypassNetworks bounds the networks every client leaves out of its tunnel.
const MaxBypassNetworks = 64

// canonicalBypassNetwork accepts an IPv4 address or network of /8 and longer: a shorter one would
// take most of the internet out of the VPN. It returns the network address form, "" when invalid.
func canonicalBypassNetwork(value string) string {
	value = strings.TrimSpace(value)
	if len(value) > 18 {
		return ""
	}
	prefix, err := netip.ParsePrefix(value)
	if err != nil {
		ip, ipErr := netip.ParseAddr(value)
		if ipErr != nil {
			return ""
		}
		prefix = netip.PrefixFrom(ip, ip.BitLen())
	}
	if !prefix.Addr().Is4() || prefix.Bits() < 8 {
		return ""
	}
	return prefix.Masked().String()
}

var sharedDomain = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$`)
var sharedID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

func publicDNSIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast() && !netip.MustParsePrefix("100.64.0.0/10").Contains(ip)
}

func validSharedDNS(value string) bool {
	if len(value) == 0 || len(value) > 512 || strings.HasSuffix(value, ":") || strings.ContainsAny(value, "\\%") || strings.IndexFunc(value, unicode.IsSpace) >= 0 || strings.IndexFunc(value, unicode.IsControl) >= 0 {
		return false
	}
	if ip, err := netip.ParseAddr(value); err == nil {
		return publicDNSIP(ip)
	}
	if address, err := netip.ParseAddrPort(value); err == nil {
		return address.Port() > 0 && publicDNSIP(address.Addr())
	}
	u, err := url.Parse(value)
	if err != nil || u.User != nil || u.Fragment != "" || u.Hostname() == "" {
		return false
	}
	if u.Scheme != "tls" && u.Scheme != "https" && u.Scheme != "tcp" && u.Scheme != "quic" {
		return false
	}
	if u.Port() != "" {
		n, err := strconv.Atoi(u.Port())
		if err != nil || n < 1 || n > 65535 {
			return false
		}
	}
	if ip, err := netip.ParseAddr(u.Hostname()); err == nil {
		if !publicDNSIP(ip) {
			return false
		}
	} else if !sharedDomain.MatchString(strings.ToLower(u.Hostname())) || strings.Trim(u.Hostname(), "0123456789.") == "" || len(u.Hostname()) > 253 {
		return false
	}
	for _, label := range strings.Split(u.Hostname(), ".") {
		if len(label) > 63 {
			return false
		}
	}
	return u.Scheme == "https" || ((u.Path == "" || u.Path == "/") && u.RawQuery == "")
}

// canonicalSharedDNS matches the host/port spelling the Windows client keeps.
func canonicalSharedDNS(value string) string {
	if ip, err := netip.ParseAddr(value); err == nil {
		return ip.String()
	}
	if address, err := netip.ParseAddrPort(value); err == nil {
		return address.String()
	}
	u, err := url.Parse(value)
	if err != nil {
		return value
	}
	host := strings.ToLower(u.Hostname())
	if ip, err := netip.ParseAddr(host); err == nil {
		host = ip.String()
	}
	port := u.Port()
	if u.Scheme == "https" && port == "443" {
		port = ""
	}
	if port != "" {
		host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	u.Host = host
	if u.Scheme == "https" {
		if u.Path == "" {
			u.Path = "/"
		}
	} else {
		u.Path = ""
	}
	return u.String()
}

func (settings *ClientSettings) Validate() error {
	if settings.Version != 1 || settings.Revision < 0 || len(settings.RuleSets) > 10 || len(settings.DNSServers) > 8 {
		return ErrClientSettings
	}
	seen := map[string]bool{}
	for i, dns := range settings.DNSServers {
		if !validSharedDNS(dns) {
			return ErrClientSettings
		}
		dns = canonicalSharedDNS(dns)
		if seen[dns] {
			return ErrClientSettings
		}
		seen[dns] = true
		settings.DNSServers[i] = dns
	}
	if len(settings.BypassNetworks) > MaxBypassNetworks {
		return ErrClientSettings
	}
	seen = map[string]bool{}
	for i, network := range settings.BypassNetworks {
		network = canonicalBypassNetwork(network)
		if network == "" || seen[network] {
			return ErrClientSettings
		}
		seen[network] = true
		settings.BypassNetworks[i] = network
	}
	if settings.BypassNetworks == nil {
		settings.BypassNetworks = []string{}
	}
	seen = map[string]bool{}
	names := map[string]bool{}
	for i := range settings.RuleSets {
		set := &settings.RuleSets[i]
		set.Name = strings.TrimSpace(set.Name)
		name := strings.ToLower(set.Name)
		if !sharedID.MatchString(set.ID) || seen[set.ID] || len(utf16.Encode([]rune(set.Name))) < 1 || len(utf16.Encode([]rune(set.Name))) > 40 || strings.IndexFunc(set.Name, unicode.IsControl) >= 0 || names[name] {
			return ErrClientSettings
		}
		seen[set.ID] = true
		names[name] = true
		if set.Routing.Mode != "general" && set.Routing.Mode != "selective" {
			return ErrClientSettings
		}
		if len(set.Routing.Destinations) > 256 || len(set.Routing.Applications) > 100 {
			return ErrClientSettings
		}
		targets := map[string]bool{}
		for j, value := range set.Routing.Destinations {
			value = canonicalDestination(value)
			if value == "" || targets[value] {
				return ErrClientSettings
			}
			targets[value] = true
			set.Routing.Destinations[j] = value
		}
		apps := map[string]bool{}
		for _, app := range set.Routing.Applications {
			name := strings.ToLower(app.Name)
			if !validProcessName(app.Name) || apps[name] || (app.Action != "vpn" && app.Action != "direct") {
				return ErrClientSettings
			}
			apps[name] = true
		}
		if set.Routing.Destinations == nil {
			set.Routing.Destinations = []string{}
		}
		if set.Routing.Applications == nil {
			set.Routing.Applications = []SharedAppRule{}
		}
	}
	if settings.RuleSets == nil {
		settings.RuleSets = []SharedRuleSet{}
	}
	if len(settings.ServerRoutes) > MaxServerRoutes {
		return ErrClientSettings
	}
	servers := map[string]bool{}
	for i := range settings.ServerRoutes {
		route := &settings.ServerRoutes[i]
		if !sharedID.MatchString(route.Server) || servers[route.Server] || len(route.Destinations) > MaxRouteDestinations || len(route.Applications) > MaxRouteApplications || len(route.MacApplications) > MaxRouteApplications {
			return ErrClientSettings
		}
		if len(route.Destinations) == 0 && len(route.Applications) == 0 && len(route.MacApplications) == 0 {
			return ErrClientSettings
		}
		servers[route.Server] = true
		targets := map[string]bool{}
		for j, value := range route.Destinations {
			value = canonicalDestination(value)
			if value == "" || targets[value] {
				return ErrClientSettings
			}
			targets[value] = true
			route.Destinations[j] = value
		}
		apps := map[string]bool{}
		for j, name := range route.Applications {
			name = strings.TrimSpace(name)
			if !validProcessName(name) || apps[strings.ToLower(name)] {
				return ErrClientSettings
			}
			apps[strings.ToLower(name)] = true
			route.Applications[j] = name
		}
		macApps := map[string]bool{}
		for j, name := range route.MacApplications {
			name = strings.TrimSpace(name)
			if !validMacProcessName(name) || macApps[strings.ToLower(name)] {
				return ErrClientSettings
			}
			macApps[strings.ToLower(name)] = true
			route.MacApplications[j] = name
		}
		if route.Destinations == nil {
			route.Destinations = []string{}
		}
		if route.Applications == nil {
			route.Applications = []string{}
		}
		if route.MacApplications == nil {
			route.MacApplications = []string{}
		}
	}
	if settings.ServerRoutes == nil {
		settings.ServerRoutes = []ServerRoute{}
	}
	data, err := json.Marshal(settings)
	if err != nil || len(data) > 128*1024 {
		return ErrClientSettings
	}
	return nil
}

func (s *Store) ClientSettings(ctx context.Context) (ClientSettings, error) {
	var data string
	err := s.db.QueryRowContext(ctx, "SELECT settings FROM client_settings WHERE id=1").Scan(&data)
	var settings ClientSettings
	if err == nil {
		err = json.Unmarshal([]byte(data), &settings)
	}
	return settings, err
}
func (s *Store) SaveClientSettings(ctx context.Context, actor string, settings ClientSettings) (ClientSettings, error) {
	if err := settings.Validate(); err != nil {
		return settings, err
	}
	if len(settings.ServerRoutes) > 0 {
		nodes, err := s.ListNodes(ctx)
		if err != nil {
			return settings, err
		}
		known := map[string]bool{"main": true}
		for _, n := range nodes {
			known[n.ID] = true
		}
		for _, route := range settings.ServerRoutes {
			if !known[route.Server] {
				return settings, ErrClientSettings
			}
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return settings, err
	}
	defer tx.Rollback()
	var revision int64
	if err = tx.QueryRowContext(ctx, "SELECT revision FROM client_settings WHERE id=1").Scan(&revision); err != nil {
		return settings, err
	}
	if revision != settings.Revision {
		return settings, ErrSettingsConflict
	}
	settings.Revision++
	data, err := json.Marshal(settings)
	if err != nil {
		return settings, err
	}
	result, err := tx.ExecContext(ctx, "UPDATE client_settings SET revision=?,settings=? WHERE id=1 AND revision=?", settings.Revision, string(data), revision)
	if err != nil {
		return settings, err
	}
	count, _ := result.RowsAffected()
	if count != 1 {
		return settings, ErrSettingsConflict
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO audit(happened_at,actor,action,target) VALUES(strftime('%Y-%m-%dT%H:%M:%SZ','now'),?,'subscription.settings_updated','all')", actor); err != nil {
		return settings, err
	}
	return settings, tx.Commit()
}
