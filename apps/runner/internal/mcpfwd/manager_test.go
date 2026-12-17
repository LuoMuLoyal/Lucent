package mcpfwd

import (
	"context"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestCallToolInProcess(t *testing.T) {
	ctx := context.Background()
	server := mcp.NewServer(&mcp.Implementation{Name: "echo", Version: "v1"}, nil)
	mcp.AddTool(server, &mcp.Tool{Name: "ping", Description: "pong"},
		func(_ context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
			return &mcp.CallToolResult{
				Content: []mcp.Content{&mcp.TextContent{Text: "pong"}},
			}, nil, nil
		},
	)

	ct, st := mcp.NewInMemoryTransports()
	go func() {
		if _, err := server.Connect(ctx, st, nil); err != nil {
			t.Errorf("server connect: %v", err)
		}
	}()

	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "v1"}, nil)
	session, err := client.Connect(ctx, ct, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = session.Close() })

	mgr := NewManager(nil)
	mgr.AttachSession("echo", session)

	res := mgr.CallTool(ctx, CallParams{Server: "echo", Tool: "ping"})
	if !res.OK {
		t.Fatalf("%+v", res)
	}
	if len(res.Content) == 0 {
		t.Fatalf("empty content: %+v", res)
	}
}

func TestCallToolMissingServer(t *testing.T) {
	mgr := NewManager(map[string]ServerConfig{
		"docs": {Command: "false"},
	})
	res := mgr.CallTool(context.Background(), CallParams{Server: "missing", Tool: "x"})
	if res.OK || res.Code != "MCP_SERVER_UNAVAILABLE" {
		t.Fatalf("%+v", res)
	}
}
