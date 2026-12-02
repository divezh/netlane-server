package update

import (
	"context"
	"encoding/json"
	"strings"
)

// ClientVersionFloor returns the version below which both stable desktop channels offer an update.
// Subscription records do not reliably identify the operating system.
func ClientVersionFloor(ctx context.Context) string {
	versions := make(chan string, 2)
	for _, repo := range []string{"netlane-windows", "netlane-macos"} {
		go func() {
			data, err := fetchRelease(ctx, nil, "https://api.github.com/repos/divezh/"+repo+"/releases/latest")
			if err != nil {
				versions <- ""
				return
			}
			versions <- stableClientVersion(data)
		}()
	}
	first, second := <-versions, <-versions
	if first == "" || second == "" {
		return ""
	}
	if Compare(first, second) < 0 {
		return first
	}
	return second
}

func stableClientVersion(data []byte) string {
	var r release
	if len(data) > maxRelease || json.Unmarshal(data, &r) != nil || r.Draft || r.Prerelease || r.Published == "" {
		return ""
	}
	if version, ok := strings.CutPrefix(r.Tag, "v"); ok && versionPattern.MatchString(version) {
		return version
	}
	return ""
}
