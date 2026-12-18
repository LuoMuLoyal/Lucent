package pair

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// Request is POST /api/v1/runners/pair body.
type Request struct {
	Code                 string   `json:"code"`
	DisplayName          string   `json:"displayName"`
	Platform             string   `json:"platform"`
	Capabilities         []string `json:"capabilities,omitempty"`
	ApprovedCapabilities []string `json:"approvedCapabilities,omitempty"`
	ProtocolVersion      int      `json:"protocolVersion,omitempty"`
}

// Response is the pairing success payload from Lucent.
type Response struct {
	DeviceID             string   `json:"deviceId"`
	DeviceToken          string   `json:"deviceToken"`
	ProtocolVersion      int      `json:"protocolVersion"`
	ApprovedCapabilities []string `json:"approvedCapabilities"`
}

// Client talks to the Lucent runner HTTP API.
type Client struct {
	BaseURL    string
	HTTPClient *http.Client
}

func (c *Client) http() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{Timeout: 30 * time.Second}
}

// Pair exchanges a one-time code for a device token.
func (c *Client) Pair(ctx context.Context, req Request) (*Response, error) {
	base := strings.TrimRight(c.BaseURL, "/")
	url := base + "/runners/pair"
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")

	res, err := c.http().Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("pair failed: HTTP %d: %s", res.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out Response
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("pair decode: %w", err)
	}
	if out.DeviceID == "" || out.DeviceToken == "" {
		return nil, fmt.Errorf("pair response missing deviceId or deviceToken")
	}
	return &out, nil
}
