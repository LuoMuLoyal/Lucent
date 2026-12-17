package sysrun

import (
	"os/exec"
)

// WhichParams is the invoke payload for command system.which.
type WhichParams struct {
	Bin string `json:"bin"`
}

// WhichResult mirrors a minimal OpenClaw system.which payload.
type WhichResult struct {
	OK      bool   `json:"ok"`
	Code    string `json:"code,omitempty"`
	Message string `json:"message,omitempty"`
	Bin     string `json:"bin,omitempty"`
	Path    string `json:"path,omitempty"`
}

// Which resolves an executable on PATH (OpenClaw system.which subset).
func Which(params WhichParams) WhichResult {
	if params.Bin == "" {
		return WhichResult{OK: false, Code: "INVALID_REQUEST", Message: "bin is required"}
	}
	path, err := exec.LookPath(params.Bin)
	if err != nil {
		return WhichResult{OK: false, Code: "NOT_FOUND", Message: err.Error(), Bin: params.Bin}
	}
	return WhichResult{OK: true, Bin: params.Bin, Path: path}
}
