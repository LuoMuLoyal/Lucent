package fsops

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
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
	if !wrote.OK || wrote.BackupPath != "" {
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

func TestFileWriteOverwriteKeepsHistory(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "nested", "note.md")
	oldPayload := base64.StdEncoding.EncodeToString([]byte("old-body"))
	created := FileWrite(FileWriteParams{
		Path:          path,
		ContentBase64: oldPayload,
		CreateParents: true,
		Workspace:     root,
	})
	if !created.OK {
		t.Fatalf("%+v", created)
	}

	next := base64.StdEncoding.EncodeToString([]byte("new-body"))
	wrote := FileWrite(FileWriteParams{
		Path:          path,
		ContentBase64: next,
		Overwrite:     true,
		Workspace:     root,
	})
	if !wrote.OK {
		t.Fatalf("%+v", wrote)
	}
	if !strings.HasPrefix(wrote.BackupPath, ".lucent-history/") ||
		!strings.HasSuffix(wrote.BackupPath, "_note.md") {
		t.Fatalf("backup path: %q", wrote.BackupPath)
	}
	backupAbs := filepath.Join(root, filepath.FromSlash(wrote.BackupPath))
	saved, err := os.ReadFile(backupAbs)
	if err != nil || string(saved) != "old-body" {
		t.Fatalf("history=%q err=%v", saved, err)
	}
	body, err := os.ReadFile(path)
	if err != nil || string(body) != "new-body" {
		t.Fatalf("body=%q err=%v", body, err)
	}
}
