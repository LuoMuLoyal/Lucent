package workspace

import (
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
)

//go:embed templates/AGENTS.md templates/SOUL.md templates/IDENTITY.md templates/USER.md templates/MEMORY.md templates/BOOTSTRAP.md templates/BOOT.md templates/NOTICE.md templates/minimal/AGENTS.md
var templateFS embed.FS

// Result summarizes what Seed wrote or skipped.
type Result struct {
	WorkspaceDir string
	Pack         Pack
	Written      []string
	Skipped      []string
}

// DefaultDir returns ~/Luminous (or %USERPROFILE%\Luminous on Windows).
func DefaultDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Luminous"), nil
}

// Seed creates the workspace and writes missing bootstrap files.
// Existing files are never overwritten (OpenClaw setup posture).
func Seed(dir string, pack Pack) (*Result, error) {
	if dir == "" {
		var err error
		dir, err = DefaultDir()
		if err != nil {
			return nil, err
		}
	}
	dir = filepath.Clean(dir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	out := &Result{WorkspaceDir: dir, Pack: pack}
	if pack == PackNone {
		return out, nil
	}

	files, err := filesForPack(pack)
	if err != nil {
		return nil, err
	}
	for name, content := range files {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return nil, err
		}
		if _, err := os.Stat(path); err == nil {
			out.Skipped = append(out.Skipped, name)
			continue
		} else if !os.IsNotExist(err) {
			return nil, err
		}
		mode := fs.FileMode(0o600)
		if runtime.GOOS == "windows" {
			mode = 0o644
		}
		if err := os.WriteFile(path, content, mode); err != nil {
			return nil, fmt.Errorf("seed %s: %w", name, err)
		}
		out.Written = append(out.Written, name)
	}

	for _, sub := range []string{"memory", "attachments"} {
		subDir := filepath.Join(dir, sub)
		if err := os.MkdirAll(subDir, 0o700); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func filesForPack(pack Pack) (map[string][]byte, error) {
	switch pack {
	case PackMinimal:
		body, err := templateFS.ReadFile("templates/minimal/AGENTS.md")
		if err != nil {
			return nil, err
		}
		return map[string][]byte{"AGENTS.md": body}, nil
	case PackOpenClaw:
		names := []string{
			"AGENTS.md",
			"SOUL.md",
			"IDENTITY.md",
			"USER.md",
			"MEMORY.md",
			"BOOTSTRAP.md",
			"BOOT.md",
			"NOTICE.md",
		}
		out := make(map[string][]byte, len(names))
		for _, name := range names {
			body, err := templateFS.ReadFile("templates/" + name)
			if err != nil {
				return nil, err
			}
			out[name] = body
		}
		return out, nil
	default:
		return map[string][]byte{}, nil
	}
}
