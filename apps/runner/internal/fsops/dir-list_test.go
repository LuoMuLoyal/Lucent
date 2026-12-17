package fsops

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestDirListRelativePathDefaultsToWorkspace(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "AGENTS.md"), []byte("# a"), 0o600); err != nil {
		t.Fatal(err)
	}
	res := DirList(DirListParams{Path: ".", Workspace: root})
	if !res.OK {
		t.Fatalf("%s: %s", res.Code, res.Message)
	}
	if len(res.Entries) < 1 {
		t.Fatalf("entries=%v", res.Entries)
	}
}

func TestDirListUnderWorkspace(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("hi"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "sub"), 0o700); err != nil {
		t.Fatal(err)
	}
	res := DirList(DirListParams{Path: root, Workspace: root})
	if !res.OK {
		t.Fatalf("%+v", res)
	}
	if len(res.Entries) < 2 {
		t.Fatalf("entries=%v", res.Entries)
	}
}

func TestDirListRejectsOutsideWorkspace(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Dir(root)
	absOutside := outside
	if !filepath.IsAbs(absOutside) {
		t.Fatal("need abs")
	}
	res := DirList(DirListParams{Path: absOutside, Workspace: root})
	if res.OK || res.Code != CodeOutsideWorkspace {
		t.Fatalf("%+v", res)
	}
}

func TestFileFetch(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "note.md")
	if err := os.WriteFile(path, []byte("# hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	res := FileFetch(FileFetchParams{Path: path, Workspace: root})
	if !res.OK || !res.IsText || res.Content == "" {
		t.Fatalf("%+v", res)
	}
	if runtime.GOOS == "windows" {
		// path forms differ; just ensure under workspace passed
		return
	}
}
