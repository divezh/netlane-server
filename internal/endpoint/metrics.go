package endpoint

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
)

type Client struct {
	Username string  `json:"username"`
	IP       *string `json:"ip"`
	Sessions uint64  `json:"sessions"`
	Inbound  uint64  `json:"inbound"`
	Outbound uint64  `json:"outbound"`
	// Transport is how the open sessions are connected: «HTTP/2», «HTTP/3» or both joined with « + ».
	// The endpoint tells it only in /metrics; empty when unknown.
	Transport string `json:"transport,omitempty"`
	// Country is filled by the panel from its local GeoIP database, not by the
	// endpoint: the endpoint reports addresses, the panel decides what they mean.
	Country string `json:"country,omitempty"`
}
type Metrics struct {
	address string
	client  *http.Client
}

func NewMetrics(address string) (*Metrics, error) {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	ip := net.ParseIP(host)
	if ip == nil || !ip.IsLoopback() {
		return nil, errors.New("metrics address must be a loopback IP")
	}
	return &Metrics{address: address, client: &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{Proxy: nil}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}
func (m *Metrics) Clients(ctx context.Context) ([]Client, error) {
	data, err := m.get(ctx, "/clients")
	if err != nil {
		return nil, err
	}
	var clients []Client
	err = json.Unmarshal(data, &clients)
	if clients == nil {
		clients = []Client{}
	}
	if err != nil {
		return clients, err
	}
	// Only an addition: without it the panel shows the number of connections instead.
	if text, err := m.get(ctx, "/metrics"); err == nil {
		transports := sessionTransports(text)
		for i := range clients {
			if clients[i].Sessions > 0 {
				clients[i].Transport = transports[clients[i].Username]
			}
		}
	}
	return clients, nil
}

var (
	sessionsLine  = regexp.MustCompile(`(?m)^client_sessions_per_user\{([^}\n]*)\} ([0-9]+)$`)
	usernameLabel = regexp.MustCompile(`(?:^|,)username="([a-zA-Z0-9_-]+)"`)
	protocolLabel = regexp.MustCompile(`(?:^|,)protocol_type="HTTP([123])"`)
)

// sessionTransports reads which HTTP versions each user's open sessions use from the endpoint's
// Prometheus text: client_sessions_per_user{protocol_type="HTTP2",username="alex"} 1.
func sessionTransports(text []byte) map[string]string {
	found := map[string][]string{}
	for _, line := range sessionsLine.FindAllSubmatch(text, -1) {
		user, protocol := usernameLabel.FindSubmatch(line[1]), protocolLabel.FindSubmatch(line[1])
		if user == nil || protocol == nil || string(line[2]) == "0" {
			continue
		}
		found[string(user[1])] = append(found[string(user[1])], "HTTP/"+string(protocol[1]))
	}
	out := make(map[string]string, len(found))
	for user, list := range found {
		slices.Sort(list)
		out[user] = strings.Join(slices.Compact(list), " + ")
	}
	return out
}

func (m *Metrics) get(ctx context.Context, path string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+m.address+path, nil)
	if err != nil {
		return nil, err
	}
	resp, err := m.client.Do(req)
	if err != nil {
		return nil, errors.New("TrustTunnel metrics unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("TrustTunnel %s returned %d; check per_client_metrics", path, resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, (1<<20)+1))
	if err != nil {
		return nil, err
	}
	if len(data) > 1<<20 {
		return nil, errors.New("metrics response too large")
	}
	return data, nil
}
