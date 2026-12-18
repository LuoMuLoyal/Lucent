package fsops

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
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
// BackupPath is set when an existing file was copied under .lucent-history first.
type FileWriteResult struct {
	OK         bool   `json:"ok"`
	Code       string `json:"code,omitempty"`
	Message    string `json:"message,omitempty"`
	Path       string `json:"path,omitempty"`
	Bytes      int    `json:"bytes,omitempty"`
	Sha256     string `json:"sha256,omitempty"`
	BackupPath string `json:"backupPath,omitempty"`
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

	var backupPath string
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
		rel, backupErr := backupBeforeOverwrite(params.Workspace, abs)
		if backupErr != nil {
			return FileWriteResult{OK: false, Code: "WRITE_ERROR", Message: backupErr.Error()}
		}
		backupPath = rel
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
	out := FileWriteResult{
		OK:         true,
		Path:       abs,
		Bytes:      len(raw),
		Sha256:     digest,
		BackupPath: backupPath,
	}
	if backupPath != "" {
		out.Message = "previous content saved to " + backupPath + "; copy it back to undo"
	}
	return out
}

// backupBeforeOverwrite copies the current file into
// <workspace>/.lucent-history/<timestamp>_<basename>, creating parents.
// The returned path is slash-separated and relative to the workspace root.
func backupBeforeOverwrite(workspace, abs string) (string, error) {
	root := workspace
	if root == "" {
		root = filepath.Dir(abs)
	}
	dir := filepath.Join(root, ".lucent-history")
	if info, err := os.Lstat(dir); err == nil {
		if info.Mode()&os.ModeSymlink != 0 {
			return "", fmt.Errorf(".lucent-history is a symlink")
		}
		if !info.IsDir() {
			return "", fmt.Errorf(".lucent-history exists and is not a directory")
		}
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}

	base := filepath.Base(abs)
	stamp := time.Now().UTC().Format("20060102T150405.000000000")
	var dest string
	copied := false
	for n := 0; n < 8; n++ {
		name := stamp + "_" + base
		if n > 0 {
			name = fmt.Sprintf("%s_%d_%s", stamp, n, base)
		}
		dest = filepath.Join(dir, name)
		err := copyFileExclusive(abs, dest)
		if err == nil {
			copied = true
			break
		}
		if os.IsExist(err) {
			continue
		}
		return "", err
	}
	if !copied {
		return "", fmt.Errorf("could not allocate a history path")
	}
	rel, err := filepath.Rel(root, dest)
	if err != nil {
		return filepath.ToSlash(dest), nil
	}
	return filepath.ToSlash(rel), nil
}

func copyFileExclusive(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()
	if copyErr != nil {
		_ = os.Remove(dst)
		return copyErr
	}
	if closeErr != nil {
		_ = os.Remove(dst)
		return closeErr
	}
	return nil
}
