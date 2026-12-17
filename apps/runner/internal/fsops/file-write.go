package fsops

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
)

// OpenClaw file-write.ts MAX_CONTENT_BYTES.
const FileWriteMaxContentBytes = 16 * 1024 * 1024

// FileWriteParams is the invoke payload for command file.write.
type FileWriteParams struct {
	Path           string `json:"path"`
	ContentBase64  string `json:"contentBase64"`
	Overwrite      bool   `json:"overwrite"`
	CreateParents  bool   `json:"createParents"`
	ExpectedSha256 string `json:"expectedSha256"`
	Workspace      string `json:"-"`
}

// FileWriteResult mirrors OpenClaw handleFileWrite success/error JSON (subset).
type FileWriteResult struct {
	OK      bool   `json:"ok"`
	Code    string `json:"code,omitempty"`
	Message string `json:"message,omitempty"`
	Path    string `json:"path,omitempty"`
	Bytes   int    `json:"bytes,omitempty"`
	Sha256  string `json:"sha256,omitempty"`
}

// FileWrite writes base64 content under the workspace root.
// Ported from OpenClaw file-write.ts (no duplex / binding preflight yet).
func FileWrite(params FileWriteParams) FileWriteResult {
	abs, pathErr := ResolveUnderWorkspace(params.Workspace, params.Path)
	if pathErr != nil {
		return FileWriteResult{OK: false, Code: pathErr.Code, Message: pathErr.Message}
	}
	if params.Workspace != "" {
		if err := EnsureUnderRoot(params.Workspace, abs); err != nil {
			return FileWriteResult{OK: false, Code: err.Code, Message: err.Message}
		}
	}
	raw, err := base64.StdEncoding.DecodeString(params.ContentBase64)
	if err != nil {
		// try raw std without padding variants
		raw, err = base64.RawStdEncoding.DecodeString(params.ContentBase64)
		if err != nil {
			return FileWriteResult{OK: false, Code: "INVALID_BASE64", Message: "contentBase64 is not valid base64"}
		}
	}
	if len(raw) > FileWriteMaxContentBytes {
		return FileWriteResult{
			OK:      false,
			Code:    "FILE_TOO_LARGE",
			Message: "decoded content exceeds 16 MB maximum",
		}
	}
	sum := sha256.Sum256(raw)
	digest := hex.EncodeToString(sum[:])
	if params.ExpectedSha256 != "" && !strings.EqualFold(params.ExpectedSha256, digest) {
		return FileWriteResult{
			OK:      false,
			Code:    "SHA256_MISMATCH",
			Message: "content sha256 does not match expectedSha256",
		}
	}

	parent := filepath.Dir(abs)
	if info, err := os.Lstat(parent); err != nil {
		if os.IsNotExist(err) {
			if !params.CreateParents {
				return FileWriteResult{
					OK:      false,
					Code:    "PARENT_NOT_FOUND",
					Message: "parent directory does not exist: " + parent,
				}
			}
			if err := os.MkdirAll(parent, 0o700); err != nil {
				return FileWriteResult{OK: false, Code: "WRITE_ERROR", Message: err.Error()}
			}
		} else {
			r := mapOSError(err, "parent not found")
			return FileWriteResult{OK: false, Code: r.Code, Message: r.Message}
		}
	} else if info.Mode()&os.ModeSymlink != 0 {
		return FileWriteResult{
			OK:      false,
			Code:    "SYMLINK_REDIRECT",
			Message: "parent path is a symlink; refusing because followSymlinks=false",
		}
	}

	if existing, err := os.Lstat(abs); err == nil {
		if existing.Mode()&os.ModeSymlink != 0 {
			return FileWriteResult{
				OK:      false,
				Code:    "SYMLINK_TARGET_DENIED",
				Message: "path is a symlink; refusing to write through it",
			}
		}
		if existing.IsDir() {
			return FileWriteResult{OK: false, Code: "IS_DIRECTORY", Message: "path resolves to a directory"}
		}
		if !params.Overwrite {
			return FileWriteResult{
				OK:      false,
				Code:    "EXISTS_NO_OVERWRITE",
				Message: "file already exists and overwrite is false",
			}
		}
	} else if !os.IsNotExist(err) {
		r := mapOSError(err, "path not found")
		return FileWriteResult{OK: false, Code: r.Code, Message: r.Message}
	}

	tmp := abs + ".lucent-tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return FileWriteResult{OK: false, Code: "WRITE_ERROR", Message: err.Error()}
	}
	if err := os.Rename(tmp, abs); err != nil {
		_ = os.Remove(tmp)
		return FileWriteResult{OK: false, Code: "WRITE_ERROR", Message: err.Error()}
	}
	return FileWriteResult{
		OK:     true,
		Path:   abs,
		Bytes:  len(raw),
		Sha256: digest,
	}
}
