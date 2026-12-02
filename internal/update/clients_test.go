package update

import "testing"

func TestStableClientVersion(t *testing.T) {
	tests := []struct{ name, release, want string }{
		{"stable", `{"tag_name":"v0.9.4","published_at":"2026-11-25T19:46:17Z"}`, "0.9.4"},
		{"prerelease", `{"tag_name":"v0.9.5","prerelease":true,"published_at":"2026-11-26T08:33:28Z"}`, ""},
		{"compatibility build", `{"tag_name":"monterey-v0.9.5","published_at":"2026-11-26T08:33:28Z"}`, ""},
		{"draft", `{"tag_name":"v0.9.5","draft":true,"published_at":"2026-11-26T08:33:28Z"}`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := stableClientVersion([]byte(tt.release)); got != tt.want {
				t.Fatalf("got %q, want %q", got, tt.want)
			}
		})
	}
}
