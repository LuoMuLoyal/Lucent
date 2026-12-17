// Package mcpfwd hosts local MCP tool calls for lucent-runner
// (capability mcp.tools.call).
//
// Protocol I/O uses the official Go MCP SDK
// (github.com/modelcontextprotocol/go-sdk/mcp) — do not reimplement JSON-RPC.
// Invoke shape follows OpenClaw node-host mcp.tools.call.v1
// (tmp/openclaw-main/src/node-host/mcp.ts); see ../../VENDOR.md.
package mcpfwd
