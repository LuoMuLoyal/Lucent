package invoke

import (
	"encoding/json"

	"context"

	"github.com/LuoMuLoyal/lucent/runner/internal/fsops"
	"github.com/LuoMuLoyal/lucent/runner/internal/mcpfwd"
	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
	"github.com/LuoMuLoyal/lucent/runner/internal/sysrun"
)

// Request is a gateway → runner invoke frame.
type Request struct {
	Type    string          `json:"type"`
	ID      string          `json:"id"`
	Command string          `json:"command"`
	Params  json.RawMessage `json:"params"`
}

// ResultFrame is runner → gateway invoke.result.
type ResultFrame struct {
	Type   string `json:"type"`
	ID     string `json:"id"`
	OK     bool   `json:"ok"`
	Result any    `json:"result,omitempty"`
	Error  *struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

// Dispatcher routes OpenClaw-aligned commands to local handlers.
type Dispatcher struct {
	Workspace string
	Tier      policy.Tier
	MCP       *mcpfwd.Manager
}

// Handle returns an invoke.result frame.
func (d *Dispatcher) Handle(req Request) ResultFrame {
	tier := d.Tier
	if tier == "" {
		tier = policy.TierAsk
	}
	switch req.Command {
	case DirList:
		var params fsops.DirListParams
		_ = json.Unmarshal(req.Params, &params)
		params.Workspace = d.Workspace
		res := fsops.DirList(params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case FileFetch:
		var params fsops.FileFetchParams
		_ = json.Unmarshal(req.Params, &params)
		params.Workspace = d.Workspace
		res := fsops.FileFetch(params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case FileStat:
		var params fsops.FileStatParams
		_ = json.Unmarshal(req.Params, &params)
		params.Workspace = d.Workspace
		res := fsops.FileStat(params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case FileWrite:
		var params fsops.FileWriteParams
		_ = json.Unmarshal(req.Params, &params)
		params.Workspace = d.Workspace
		res := fsops.FileWrite(params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case SystemRun:
		var params sysrun.Params
		_ = json.Unmarshal(req.Params, &params)
		res := sysrun.Run(tier, params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case SystemWhich:
		var params sysrun.WhichParams
		_ = json.Unmarshal(req.Params, &params)
		res := sysrun.Which(params)
		return resultFromFS(req.ID, res.OK, res, res.Code, res.Message)
	case McpToolsCall:
		var params mcpfwd.CallParams
		_ = json.Unmarshal(req.Params, &params)
		res := d.MCP.CallTool(context.Background(), params)
		if res.OK {
			payload := map[string]any{"content": res.Content}
			if res.StructuredContent != nil {
				payload["structuredContent"] = res.StructuredContent
			}
			if res.IsError {
				payload["isError"] = true
			}
			return resultFromFS(req.ID, true, payload, "", "")
		}
		return resultFromFS(req.ID, false, res, res.Code, res.Message)
	default:
		return ResultFrame{
			Type: "invoke.result",
			ID:   req.ID,
			OK:   false,
			Error: &struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			}{Code: "UNKNOWN_COMMAND", Message: "unsupported command: " + req.Command},
		}
	}
}

func resultFromFS(id string, ok bool, result any, code, message string) ResultFrame {
	frame := ResultFrame{Type: "invoke.result", ID: id, OK: ok}
	// Always attach result so denial payloads (e.g. system.run planHash) reach
	// Lucent for fingerprint-bound approvals — Error alone used to drop them.
	if result != nil {
		frame.Result = result
	}
	if ok {
		return frame
	}
	frame.Error = &struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}{Code: code, Message: message}
	return frame
}
