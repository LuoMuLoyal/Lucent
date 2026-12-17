package fsops

import (
	"os"
	"path/filepath"
	"strconv"
)

// OpenClaw dir-list.ts defaults.
const (
	DirListDefaultMaxEntries = 200
	DirListHardMaxEntries    = 5000
)

// DirEntry is one listing row (OpenClaw dir.list shape).
type DirEntry struct {
	Name   string `json:"name"`
	Path   string `json:"path"`
	Size   int64  `json:"size"`
	IsDir  bool   `json:"isDir"`
	IsFile bool   `json:"isFile"`
	Mtime  int64  `json:"mtime"`
}

// DirListResult mirrors OpenClaw handleDirList success/error JSON.
type DirListResult struct {
	OK            bool       `json:"ok"`
	Code          string     `json:"code,omitempty"`
	Message       string     `json:"message,omitempty"`
	Path          string     `json:"path,omitempty"`
	Entries       []DirEntry `json:"entries,omitempty"`
	Truncated     bool       `json:"truncated,omitempty"`
	NextPageToken string     `json:"nextPageToken,omitempty"`
}

// DirListParams is the invoke payload for command dir.list.
type DirListParams struct {
	Path       string `json:"path"`
	PageToken  string `json:"pageToken"`
	MaxEntries int    `json:"maxEntries"`
	Workspace  string `json:"-"`
}

// DirList lists a directory under the workspace root.
// Ported from OpenClaw extensions/file-transfer dir-list.ts (subset: no binding preflight yet).
func DirList(params DirListParams) DirListResult {
	abs, pathErr := ResolveUnderWorkspace(params.Workspace, params.Path)
	if pathErr != nil {
		return DirListResult{OK: false, Code: pathErr.Code, Message: pathErr.Message}
	}
	if params.Workspace != "" {
		if err := EnsureUnderRoot(params.Workspace, abs); err != nil {
			return DirListResult{OK: false, Code: err.Code, Message: err.Message}
		}
	}
	info, err := os.Lstat(abs)
	if err != nil {
		return mapOSError(err, "path not found")
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return DirListResult{
			OK:      false,
			Code:    "SYMLINK_REDIRECT",
			Message: "path traverses a symlink; refusing because followSymlinks=false",
		}
	}
	if !info.IsDir() {
		return DirListResult{OK: false, Code: "NOT_DIRECTORY", Message: "path is not a directory"}
	}

	maxEntries := params.MaxEntries
	if maxEntries <= 0 {
		maxEntries = DirListDefaultMaxEntries
	}
	if maxEntries > DirListHardMaxEntries {
		maxEntries = DirListHardMaxEntries
	}
	offset := 0
	if params.PageToken != "" {
		if n, err := strconv.Atoi(params.PageToken); err == nil && n >= 0 {
			offset = n
		}
	}

	entries, err := os.ReadDir(abs)
	if err != nil {
		return mapOSError(err, "list failed")
	}
	total := len(entries)
	if offset > total {
		offset = total
	}
	end := offset + maxEntries
	if end > total {
		end = total
	}
	out := make([]DirEntry, 0, end-offset)
	for _, entry := range entries[offset:end] {
		full := filepath.Join(abs, entry.Name())
		var size int64
		var mtime int64
		var isDir, isFile bool
		info, err := entry.Info()
		if err == nil {
			isDir = info.IsDir()
			isFile = info.Mode().IsRegular()
			if !isDir {
				size = info.Size()
			}
			mtime = info.ModTime().UnixMilli()
		} else {
			isDir = entry.IsDir()
			isFile = !isDir
		}
		out = append(out, DirEntry{
			Name:   entry.Name(),
			Path:   full,
			Size:   size,
			IsDir:  isDir,
			IsFile: isFile,
			Mtime:  mtime,
		})
	}
	truncated := end < total
	result := DirListResult{
		OK:        true,
		Path:      abs,
		Entries:   out,
		Truncated: truncated,
	}
	if truncated {
		result.NextPageToken = strconv.Itoa(end)
	}
	return result
}

func mapOSError(err error, notFoundMsg string) DirListResult {
	if os.IsNotExist(err) {
		return DirListResult{OK: false, Code: "NOT_FOUND", Message: notFoundMsg}
	}
	if os.IsPermission(err) {
		return DirListResult{OK: false, Code: "PERMISSION_DENIED", Message: err.Error()}
	}
	return DirListResult{OK: false, Code: "READ_ERROR", Message: err.Error()}
}
