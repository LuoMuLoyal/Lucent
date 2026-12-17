package fsops

import (
	"encoding/base64"
	"os"
	"unicode/utf8"
)

// OpenClaw file-fetch-protocol defaults (shared/file-fetch-protocol.js).
const (
	FileFetchDefaultMaxBytes = 8 * 1024 * 1024
	FileFetchHardMaxBytes    = 16 * 1024 * 1024
)

// FileFetchParams is the invoke payload for command file.fetch.
type FileFetchParams struct {
	Path      string `json:"path"`
	MaxBytes  int64  `json:"maxBytes"`
	Workspace string `json:"-"`
}

// FileFetchResult mirrors OpenClaw handleFileFetch JSON (inline base64 for first slice).
type FileFetchResult struct {
	OK        bool   `json:"ok"`
	Code      string `json:"code,omitempty"`
	Message   string `json:"message,omitempty"`
	Path      string `json:"path,omitempty"`
	Size      int64  `json:"size,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
	Encoding  string `json:"encoding,omitempty"`
	Content   string `json:"content,omitempty"`
	IsText    bool   `json:"isText,omitempty"`
}

// FileFetch reads a file under the workspace root.
// Ported from OpenClaw file-fetch.ts (subset: single-shot base64, no duplex chunks yet).
func FileFetch(params FileFetchParams) FileFetchResult {
	abs, pathErr := ResolveUnderWorkspace(params.Workspace, params.Path)
	if pathErr != nil {
		return FileFetchResult{OK: false, Code: pathErr.Code, Message: pathErr.Message}
	}
	if params.Workspace != "" {
		if err := EnsureUnderRoot(params.Workspace, abs); err != nil {
			return FileFetchResult{OK: false, Code: err.Code, Message: err.Message}
		}
	}
	info, err := os.Lstat(abs)
	if err != nil {
		r := mapOSError(err, "file not found")
		return FileFetchResult{OK: false, Code: r.Code, Message: r.Message}
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return FileFetchResult{
			OK:      false,
			Code:    "SYMLINK_REDIRECT",
			Message: "path is a symlink; refusing because followSymlinks=false",
		}
	}
	if info.IsDir() {
		return FileFetchResult{OK: false, Code: "IS_DIRECTORY", Message: "path resolves to a directory"}
	}
	maxBytes := params.MaxBytes
	if maxBytes <= 0 {
		maxBytes = FileFetchDefaultMaxBytes
	}
	if maxBytes > FileFetchHardMaxBytes {
		maxBytes = FileFetchHardMaxBytes
	}
	if info.Size() > maxBytes {
		return FileFetchResult{
			OK:      false,
			Code:    "FILE_TOO_LARGE",
			Message: "file exceeds maxBytes",
			Path:    abs,
			Size:    info.Size(),
		}
	}
	raw, err := os.ReadFile(abs)
	if err != nil {
		r := mapOSError(err, "file not found")
		return FileFetchResult{OK: false, Code: r.Code, Message: r.Message}
	}
	truncated := false
	if int64(len(raw)) > maxBytes {
		raw = raw[:maxBytes]
		truncated = true
	}
	isText := looksLikePlainText(raw)
	return FileFetchResult{
		OK:        true,
		Path:      abs,
		Size:      info.Size(),
		Truncated: truncated,
		Encoding:  "base64",
		Content:   base64.StdEncoding.EncodeToString(raw),
		IsText:    isText,
	}
}

func looksLikePlainText(buf []byte) bool {
	if len(buf) == 0 {
		return true
	}
	sample := buf
	if len(sample) > 8192 {
		sample = sample[:8192]
	}
	if !utf8.Valid(sample) {
		return false
	}
	control := 0
	for _, b := range sample {
		if b == 0 {
			return false
		}
		if b < 0x20 && b != '\t' && b != '\n' && b != '\r' {
			control++
		}
	}
	return float64(control)/float64(len(sample)) < 0.01
}
