package fsops

import (
	"os"
)

// FileStatParams is the invoke payload for command file.stat.
// OpenClaw: extensions/file-transfer/src/node-host/file-stat.ts
type FileStatParams struct {
	Path      string `json:"path"`
	Workspace string `json:"-"`
}

// FileStatResult mirrors OpenClaw handleFileStat JSON (subset without binding preflight).
type FileStatResult struct {
	OK      bool   `json:"ok"`
	Code    string `json:"code,omitempty"`
	Message string `json:"message,omitempty"`
	Path    string `json:"path,omitempty"`
	Type    string `json:"type,omitempty"` // file | directory
	Size    int64  `json:"size,omitempty"`
	MtimeMs int64  `json:"mtimeMs,omitempty"`
}

// FileStat returns metadata for a path under the workspace.
func FileStat(params FileStatParams) FileStatResult {
	abs, pathErr := ResolveUnderWorkspace(params.Workspace, params.Path)
	if pathErr != nil {
		return FileStatResult{OK: false, Code: pathErr.Code, Message: pathErr.Message}
	}
	if params.Workspace != "" {
		if err := EnsureUnderRoot(params.Workspace, abs); err != nil {
			return FileStatResult{OK: false, Code: err.Code, Message: err.Message}
		}
	}
	info, err := os.Lstat(abs)
	if err != nil {
		r := mapOSError(err, "path not found")
		return FileStatResult{OK: false, Code: r.Code, Message: r.Message}
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return FileStatResult{
			OK:      false,
			Code:    "SYMLINK_REDIRECT",
			Message: "path traverses a symlink; refusing because followSymlinks=false",
		}
	}
	var kind string
	switch {
	case info.IsDir():
		kind = "directory"
	case info.Mode().IsRegular():
		kind = "file"
	default:
		return FileStatResult{
			OK:      false,
			Code:    "UNSUPPORTED_FILE_TYPE",
			Message: "only regular files and directories are supported",
			Path:    abs,
		}
	}
	size := info.Size()
	if info.IsDir() {
		size = 0
	}
	return FileStatResult{
		OK:      true,
		Path:    abs,
		Type:    kind,
		Size:    size,
		MtimeMs: info.ModTime().UnixMilli(),
	}
}
