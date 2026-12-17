package fsops

import (
	"fmt"
	"path/filepath"
	"strings"
)

// PathError codes align with OpenClaw file-transfer path-errors.ts.
const (
	CodeInvalidPath          = "INVALID_PATH"
	CodeOutsideWorkspace     = "OUTSIDE_WORKSPACE"
	CodeCanonicalPathChanged = "CANONICAL_PATH_CHANGED"
)

// PathError is a structured fs path rejection.
type PathError struct {
	Code    string
	Message string
}

func (e *PathError) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

// ReadAbsolutePath validates an absolute path string.
// Ported from OpenClaw path-errors.ts `readAbsolutePath`.
func ReadAbsolutePath(input string) (string, *PathError) {
	if input == "" {
		return "", &PathError{Code: CodeInvalidPath, Message: "path required"}
	}
	if strings.ContainsRune(input, 0) {
		return "", &PathError{Code: CodeInvalidPath, Message: "path contains NUL byte"}
	}
	if !filepath.IsAbs(input) {
		return "", &PathError{Code: CodeInvalidPath, Message: "path must be absolute"}
	}
	return filepath.Clean(input), nil
}

// EnsureUnderRoot requires cleaned absolute path to stay under workspace root.
// Default OpenClaw posture: workspace is a default cwd, not a hard sandbox when
// absolute paths are allowed — Lucent first release keeps a hard root for
// restricted/ask tiers; full tier can widen later via allowlists.
func EnsureUnderRoot(root, absolute string) *PathError {
	rootClean := filepath.Clean(root)
	rel, err := filepath.Rel(rootClean, absolute)
	if err != nil {
		return &PathError{Code: CodeOutsideWorkspace, Message: "path is outside workspace"}
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return &PathError{Code: CodeOutsideWorkspace, Message: "path is outside workspace"}
	}
	return nil
}

// RejectCanonicalChange mirrors OpenClaw rejectCanonicalPathChange.
func RejectCanonicalChange(expected, actual string) *PathError {
	if expected == "" || expected == actual {
		return nil
	}
	return &PathError{
		Code:    CodeCanonicalPathChanged,
		Message: "resolved path differs from the authorized target",
	}
}
