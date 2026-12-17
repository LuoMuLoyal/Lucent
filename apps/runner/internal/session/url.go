package session

import (
	"fmt"
	"net/url"
	"strings"
)

// WebsocketURL turns an API base (…/api/v1) into the runner WS path.
func WebsocketURL(apiBase string) (string, error) {
	base := strings.TrimRight(strings.TrimSpace(apiBase), "/")
	if base == "" {
		return "", fmt.Errorf("empty api base url")
	}
	u, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	switch u.Scheme {
	case "https":
		u.Scheme = "wss"
	case "http":
		u.Scheme = "ws"
	case "wss", "ws":
		// already a websocket scheme
	default:
		return "", fmt.Errorf("unsupported scheme %q", u.Scheme)
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/runners/ws"
	u.RawQuery = ""
	u.Fragment = ""
	return u.String(), nil
}
