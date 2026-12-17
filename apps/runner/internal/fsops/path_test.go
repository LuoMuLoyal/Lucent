package fsops

import (
	"path/filepath"
	"runtime"
	"testing"
)

func TestReadAbsolutePath(t *testing.T) {
	if _, err := ReadAbsolutePath(""); err == nil || err.Code != CodeInvalidPath {
		t.Fatalf("empty: %#v", err)
	}
	if _, err := ReadAbsolutePath("relative/path"); err == nil || err.Code != CodeInvalidPath {
		t.Fatalf("relative: %#v", err)
	}
	abs := `/tmp/file`
	if runtime.GOOS == "windows" {
		abs = `C:\tmp\file`
	}
	got, err := ReadAbsolutePath(abs)
	if err != nil {
		t.Fatal(err)
	}
	if got != filepath.Clean(abs) {
		t.Fatalf("got %q", got)
	}
}

func TestEnsureUnderRoot(t *testing.T) {
	root := `/home/u/Luminous`
	if runtime.GOOS == "windows" {
		root = `C:\Users\u\Luminous`
	}
	inside := filepath.Join(root, "notes", "a.md")
	if err := EnsureUnderRoot(root, inside); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(root, "..", "Secrets", "x")
	outside, _ = ReadAbsolutePath(outside)
	if err := EnsureUnderRoot(root, outside); err == nil || err.Code != CodeOutsideWorkspace {
		t.Fatalf("outside: %#v", err)
	}
}
