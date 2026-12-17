package session

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/LuoMuLoyal/lucent/runner/internal/config"
	"github.com/LuoMuLoyal/lucent/runner/internal/invoke"
	"github.com/LuoMuLoyal/lucent/runner/internal/mcpfwd"
	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
	"github.com/LuoMuLoyal/lucent/runner/internal/workspace"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

const (
	protocolVersion = 1
	pingInterval    = 25 * time.Second
	readLimit       = 1 << 20
)

// Client is the outbound lucent-runner WebSocket session (OpenClaw node posture).
type Client struct {
	Cfg        *config.File
	Logger     *slog.Logger
	Dispatcher *invoke.Dispatcher
}

type helloFrame struct {
	Type            string   `json:"type"`
	ProtocolVersion int      `json:"protocolVersion"`
	DeviceID        string   `json:"deviceId"`
	DeviceToken     string   `json:"deviceToken"`
	Capabilities    []string `json:"capabilities"`
	MemoryMode      string   `json:"memoryMode,omitempty"`
}

type helloOkFrame struct {
	Type                 string   `json:"type"`
	ApprovedCapabilities []string `json:"approvedCapabilities"`
	PermissionTier       string   `json:"permissionTier"`
	MemoryMode           string   `json:"memoryMode,omitempty"`
	WorkspacePack        string   `json:"workspacePack,omitempty"`
}

type pingFrame struct {
	Type string `json:"type"`
	Ts   int64  `json:"ts"`
}

// Run connects, sends hello, then reads frames until ctx cancel.
// Reconnect with backoff is the caller's loop (see cli run).
func (c *Client) Run(ctx context.Context) error {
	logger := c.Logger
	if logger == nil {
		logger = slog.Default()
	}
	wsURL, err := WebsocketURL(c.Cfg.BaseURL)
	if err != nil {
		return err
	}
	conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		HTTPHeader: http.Header{},
	})
	if err != nil {
		return fmt.Errorf("dial %s: %w", wsURL, err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "bye")
	conn.SetReadLimit(readLimit)

	caps := invoke.DefaultDeclared
	if len(c.Cfg.ApprovedCapabilities) > 0 {
		caps = c.Cfg.ApprovedCapabilities
	}
	if err := wsjson.Write(ctx, conn, helloFrame{
		Type:            "hello",
		ProtocolVersion: protocolVersion,
		DeviceID:        c.Cfg.DeviceID,
		DeviceToken:     c.Cfg.DeviceToken,
		Capabilities:    caps,
		MemoryMode:      string(c.Cfg.MemoryMode),
	}); err != nil {
		return fmt.Errorf("hello write: %w", err)
	}

	var ok helloOkFrame
	if err := wsjson.Read(ctx, conn, &ok); err != nil {
		return fmt.Errorf("hello.ok read: %w", err)
	}
	if ok.Type != "hello.ok" {
		return fmt.Errorf("expected hello.ok, got %q", ok.Type)
	}
	logger.Info("runner session ready",
		"deviceId", c.Cfg.DeviceID,
		"tier", ok.PermissionTier,
		"approved", len(ok.ApprovedCapabilities),
		"memoryMode", ok.MemoryMode,
		"workspacePack", ok.WorkspacePack,
	)

	tier := policy.Tier(ok.PermissionTier)
	if tier == "" {
		tier = policy.TierAsk
	}
	if c.Dispatcher == nil {
		c.Dispatcher = &invoke.Dispatcher{Workspace: c.Cfg.WorkspaceDir, Tier: tier}
	} else {
		c.Dispatcher.Tier = tier
		if c.Dispatcher.Workspace == "" {
			c.Dispatcher.Workspace = c.Cfg.WorkspaceDir
		}
	}

	// Lucent-preferred prefs from hello.ok win over local runner.json.
	if err := c.applyHelloPrefs(ok); err != nil {
		logger.Warn("failed to apply hello.ok prefs", "err", err)
	}

	pingCtx, cancelPing := context.WithCancel(ctx)
	defer cancelPing()
	go c.pingLoop(pingCtx, conn, logger)

	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return err
		}
		var envelope struct {
			Type string `json:"type"`
		}
		if err := json.Unmarshal(data, &envelope); err != nil {
			logger.Warn("bad frame", "err", err)
			continue
		}
		switch envelope.Type {
		case "ping":
			var ping pingFrame
			_ = json.Unmarshal(data, &ping)
			_ = wsjson.Write(ctx, conn, pingFrame{Type: "pong", Ts: ping.Ts})
		case "pong":
			// keepalive
		case "invoke":
			var req invoke.Request
			if err := json.Unmarshal(data, &req); err != nil {
				logger.Warn("bad invoke", "err", err)
				continue
			}
			result := c.Dispatcher.Handle(req)
			if err := wsjson.Write(ctx, conn, result); err != nil {
				logger.Warn("invoke.result write failed", "err", err)
				return err
			}
		default:
			logger.Debug("ignored frame", "type", envelope.Type)
		}
	}
}

func (c *Client) applyHelloPrefs(ok helloOkFrame) error {
	if c.Cfg == nil {
		return nil
	}
	changed := false
	if ok.MemoryMode != "" {
		mode := workspace.ParseMemoryMode(ok.MemoryMode)
		if c.Cfg.MemoryMode != mode {
			c.Cfg.MemoryMode = mode
			changed = true
		}
	}
	if ok.WorkspacePack != "" {
		pack := workspace.ParsePack(ok.WorkspacePack)
		if c.Cfg.WorkspacePack != pack {
			c.Cfg.WorkspacePack = pack
			changed = true
		}
	}
	if len(ok.ApprovedCapabilities) > 0 {
		c.Cfg.ApprovedCapabilities = append([]string(nil), ok.ApprovedCapabilities...)
		changed = true
	}
	if !changed {
		return nil
	}
	return config.Save(c.Cfg)
}

func (c *Client) pingLoop(ctx context.Context, conn *websocket.Conn, logger *slog.Logger) {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := wsjson.Write(ctx, conn, pingFrame{Type: "ping", Ts: time.Now().UnixMilli()}); err != nil {
				logger.Warn("ping failed", "err", err)
				return
			}
		}
	}
}

// RunWithReconnect dials forever until ctx cancel (Orca/OpenClaw outbound reconnect posture).
func RunWithReconnect(ctx context.Context, cfg *config.File, logger *slog.Logger) error {
	if logger == nil {
		logger = slog.Default()
	}
	backoff := time.Second
	const maxBackoff = 30 * time.Second
	mcpManager := mcpfwd.NewManager(cfg.McpServers)
	defer mcpManager.Close()
	client := &Client{
		Cfg:    cfg,
		Logger: logger,
		Dispatcher: &invoke.Dispatcher{
			Workspace: cfg.WorkspaceDir,
			MCP:       mcpManager,
		},
	}
	for {
		err := client.Run(ctx)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		logger.Warn("runner session ended; reconnecting", "err", err, "backoff", backoff.String())
		timer := time.NewTimer(backoff)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
		backoff *= 2
		if backoff > maxBackoff {
			backoff = maxBackoff
		}
	}
}
