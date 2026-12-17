package fsops

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"
)

func TestFileStatAndWrite(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "nested", "note.md")
	payload := base64.StdEncoding.EncodeToString([]byte("hello"))

	missing := FileStat(FileStatParams{Path: path, Workspace: root})
	if missing.OK {
		t.Fatalf("expected missing: %+v", missing)
	}

	wrote := FileWrite(FileWriteParams{
		Path:          path,
		ContentBase64: payload,
		CreateParents: true,
		Workspace:     root,
	})
	if !wrote.OK {
		t.Fatalf("%+v", wrote)
	}

	stat := FileStat(FileStatParams{Path: path, Workspace: root})
	if !stat.OK || stat.Type != "file" || stat.Size != 5 {
		t.Fatalf("%+v", stat)
	}

	noOverwrite := FileWrite(FileWriteParams{
		Path:          path,
		ContentBase64: payload,
		Overwrite:     false,
		Workspace:     root,
	})
	if noOverwrite.OK || noOverwrite.Code != "EXISTS_NO_OVERWRITE" {
		t.Fatalf("%+v", noOverwrite)
	}

	outside := filepath.Join(filepath.Dir(root), "escape.txt")
	denied := FileWrite(FileWriteParams{
		Path:          outside,
		ContentBase64: payload,
		Workspace:     root,
	})
	if denied.OK || denied.Code != CodeOutsideWorkspace {
		t.Fatalf("%+v", denied)
	}

	body, err := os.ReadFile(path)
	if err != nil || string(body) != "hello" {
		t.Fatalf("body=%q err=%v", body, err)
	}
}
