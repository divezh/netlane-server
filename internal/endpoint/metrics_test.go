package endpoint

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMetricsAreLocalAndNeverFollowRedirects(t *testing.T) {
	if _, err := NewMetrics("example.net:1987"); err == nil {
		t.Fatal("hostname accepted")
	}
	leaked := false
	external := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { leaked = true }))
	defer external.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, external.URL, 302) }))
	defer source.Close()
	m, _ := NewMetrics(strings.TrimPrefix(source.URL, "http://"))
	if _, err := m.Clients(context.Background()); err == nil || leaked {
		t.Fatal("metrics redirect followed")
	}
}
func TestClientsAreParsedAndFailureIsNotZero(t *testing.T) {
	status := 200
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`[{"username":"alex","ip":null,"sessions":2,"inbound":10,"outbound":20}]`))
	}))
	defer source.Close()
	m, _ := NewMetrics(strings.TrimPrefix(source.URL, "http://"))
	clients, err := m.Clients(context.Background())
	if err != nil || len(clients) != 1 || clients[0].Sessions != 2 {
		t.Fatalf("parse: %v", err)
	}
	status = 404
	if _, err = m.Clients(context.Background()); err == nil {
		t.Fatal("unavailable metrics reported as zero")
	}
}

func TestClientTransports(t *testing.T) {
	metricsStatus := 200
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/metrics" {
			w.WriteHeader(metricsStatus)
			_, _ = w.Write([]byte(`# TYPE client_sessions_per_user gauge
client_sessions{protocol_type="HTTP3"} 9
client_sessions_per_user{protocol_type="HTTP3",username=""} 1
client_sessions_per_user{protocol_type="HTTP2",username="alex"} 2
client_sessions_per_user{protocol_type="HTTP3",username="alex"} 0
client_sessions_per_user{protocol_type="HTTP3",username="both"} 1
client_sessions_per_user{protocol_type="HTTP2",username="both"} 1
client_sessions_per_user{protocol_type="HTTP3",username="idle"} 1
`))
			return
		}
		_, _ = w.Write([]byte(`[{"username":"alex","sessions":2},{"username":"both","sessions":2},{"username":"idle","sessions":0},{"username":"new","sessions":1}]`))
	}))
	defer source.Close()
	m, _ := NewMetrics(strings.TrimPrefix(source.URL, "http://"))
	clients, err := m.Clients(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []string{"HTTP/2", "HTTP/2 + HTTP/3", "", ""} {
		if clients[i].Transport != want {
			t.Fatalf("%s: %q, want %q", clients[i].Username, clients[i].Transport, want)
		}
	}
	metricsStatus = 500
	if clients, err = m.Clients(context.Background()); err != nil || len(clients) != 4 || clients[0].Transport != "" {
		t.Fatalf("clients must survive without /metrics: %v %v", clients, err)
	}
}
