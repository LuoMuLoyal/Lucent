package workspace

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSeedOpenClawDoesNotOverwrite(t *testing.T) {
	dir := t.TempDir()
	custom := filepath.Join(dir, "SOUL.md")
	if err := os.WriteFile(custom, []byte("custom soul\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	first, err := Seed(dir, PackOpenClaw)
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Written) == 0 {
		t.Fatalf("expected writes, got %+v", first)
	}
	for _, name := range first.Skipped {
		if name == "SOUL.md" {
			goto soulSkipped
		}
	}
	t.Fatalf("SOUL.md should be skipped, got skipped=%v written=%v", first.Skipped, first.Written)
soulSkipped:

	body, err := os.ReadFile(custom)
	if err != nil {
		t.Fatal(err)
	}
	if string(body) != "custom soul\n" {
		t.Fatalf("overwrote SOUL.md: %q", body)
	}

	second, err := Seed(dir, PackOpenClaw)
	if err != nil {
		t.Fatal(err)
	}
	if len(second.Written) != 0 {
		t.Fatalf("second seed should write nothing: %+v", second)
	}

	for _, sub := range []string{"memory", "attachments"} {
		info, err := os.Stat(filepath.Join(dir, sub))
		if err != nil || !info.IsDir() {
			t.Fatalf("missing %s: %v", sub, err)
		}
	}
}

func TestSeedMinimal(t *testing.T) {
	dir := t.TempDir()
	res, err := Seed(dir, PackMinimal)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Written) != 1 || res.Written[0] != "AGENTS.md" {
		t.Fatalf("minimal: %+v", res)
	}
	if _, err := os.Stat(filepath.Join(dir, "SOUL.md")); !os.IsNotExist(err) {
		t.Fatalf("minimal must not seed SOUL.md")
	}
}

func TestParseDefaults(t *testing.T) {
	if ParsePack("") != PackOpenClaw {
		t.Fatal("default pack")
	}
	if ParseMemoryMode("") != MemoryBoth {
		t.Fatal("default memory")
	}
	if !MemoryBoth.UsesLocalFiles() || !MemoryBoth.UsesMem0() {
		t.Fatal("both flags")
	}
}
