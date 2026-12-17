package mcpfwd

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	defaultCallTimeout = 60 * time.Second
	maxCallTimeout     = 10 * time.Minute
	clientName         = "lucent-runner"
	clientVersion      = "0.1.0"
)

// CallParams is the invoke payload for mcp.tools.call (OpenClaw-aligned).
type CallParams struct {
	Server    string         `json:"server"`
	Tool      string         `json:"tool"`
	Arguments map[string]any `json:"arguments,omitempty"`
	TimeoutMs int            `json:"timeoutMs,omitempty"`
}

// CallResult is returned inside invoke.result (OpenClaw payload shape).
type CallResult struct {
	OK                bool           `json:"ok"`
	Code              string         `json:"code,omitempty"`
	Message           string         `json:"message,omitempty"`
	Content           []any          `json:"content,omitempty"`
	StructuredContent any            `json:"structuredContent,omitempty"`
	IsError           bool           `json:"isError,omitempty"`
	Raw               map[string]any `json:"-"`
}

type sessionEntry struct {
	session *mcp.ClientSession
	config  ServerConfig
}

// Manager keeps stdio MCP sessions keyed by server name (SDK-backed).
type Manager struct {
	mu      sync.Mutex
	servers map[string]ServerConfig
	live    map[string]*sessionEntry
	client  *mcp.Client
}

// NewManager builds a manager from configured stdio servers.
func NewManager(servers map[string]ServerConfig) *Manager {
	cp := make(map[string]ServerConfig, len(servers))
	for name, cfg := range servers {
		if name == "" || !cfg.isEnabled() || cfg.Command == "" {
			continue
		}
		cp[name] = cfg
	}
	return &Manager{
		servers: cp,
		live:    make(map[string]*sessionEntry),
		client:  mcp.NewClient(&mcp.Implementation{Name: clientName, Version: clientVersion}, nil),
	}
}

// Close tears down all live sessions.
func (m *Manager) Close() {
	if m == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for name, entry := range m.live {
		_ = entry.session.Close()
		delete(m.live, name)
	}
}

// HasServer reports whether a named server is configured.
func (m *Manager) HasServer(name string) bool {
	if m == nil {
		return false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	_, ok := m.servers[name]
	return ok
}

// AttachSession injects an already-connected SDK session (tests).
func (m *Manager) AttachSession(name string, session *mcp.ClientSession) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.servers[name] = ServerConfig{Command: "in-process"}
	m.live[name] = &sessionEntry{session: session, config: m.servers[name]}
}

// CallTool forwards tools/call via the official MCP Go SDK.
func (m *Manager) CallTool(ctx context.Context, params CallParams) CallResult {
	if m == nil {
		return CallResult{OK: false, Code: "MCP_SERVER_UNAVAILABLE", Message: "MCP manager is not configured"}
	}
	if params.Server == "" || params.Tool == "" {
		return CallResult{OK: false, Code: "INVALID_REQUEST", Message: "server and tool are required"}
	}

	timeout := defaultCallTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
		if timeout > maxCallTimeout {
			timeout = maxCallTimeout
		}
	}
	callCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	session, err := m.ensureSession(params.Server)
	if err != nil {
		return CallResult{OK: false, Code: "MCP_SERVER_UNAVAILABLE", Message: err.Error()}
	}

	res, err := session.CallTool(callCtx, &mcp.CallToolParams{
		Name:      params.Tool,
		Arguments: params.Arguments,
	})
	if err != nil {
		code := "MCP_TOOL_ERROR"
		if callCtx.Err() == context.DeadlineExceeded {
			code = "MCP_TOOL_TIMEOUT"
		}
		return CallResult{OK: false, Code: code, Message: err.Error()}
	}
	return callResultFromSDK(res)
}

func (m *Manager) ensureSession(name string) (*mcp.ClientSession, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if entry, ok := m.live[name]; ok {
		return entry.session, nil
	}
	cfg, ok := m.servers[name]
	if !ok {
		return nil, fmt.Errorf("MCP server %q is unavailable", name)
	}
	if cfg.Command == "in-process" {
		return nil, fmt.Errorf("MCP server %q is unavailable", name)
	}

	// Session lifetime is independent of per-call timeouts (OpenClaw posture).
	cmd := exec.Command(cfg.Command, cfg.Args...)
	if cfg.Cwd != "" {
		cmd.Dir = cfg.Cwd
	}
	env := os.Environ()
	for k, v := range cfg.Env {
		env = append(env, k+"="+v)
	}
	cmd.Env = env

	connectCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	session, err := m.client.Connect(connectCtx, &mcp.CommandTransport{Command: cmd}, nil)
	if err != nil {
		return nil, fmt.Errorf("connect MCP server %q: %w", name, err)
	}
	m.live[name] = &sessionEntry{session: session, config: cfg}
	return session, nil
}

func callResultFromSDK(res *mcp.CallToolResult) CallResult {
	raw, err := json.Marshal(res)
	if err != nil {
		return CallResult{OK: false, Code: "MCP_TOOL_ERROR", Message: err.Error()}
	}
	var asMap map[string]any
	if err := json.Unmarshal(raw, &asMap); err != nil {
		return CallResult{OK: false, Code: "MCP_TOOL_ERROR", Message: err.Error()}
	}
	out := CallResult{OK: true, IsError: res.IsError, Raw: asMap}
	if content, ok := asMap["content"].([]any); ok {
		out.Content = content
	}
	if sc, ok := asMap["structuredContent"]; ok {
		out.StructuredContent = sc
	}
	return out
}
