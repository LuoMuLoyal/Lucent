package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"

	"github.com/LuoMuLoyal/lucent/runner/internal/mcpfwd"
	"github.com/LuoMuLoyal/lucent/runner/internal/workspace"
)

const (
	protocolVersion = 1
	fileName        = "runner.json"
)

// File is the on-disk lucent-runner config (device auth + workspace/memory prefs).
// Only read from the fixed config directory — never from cwd/.env.
type File struct {
	BaseURL              string               `json:"baseUrl,omitempty"`
	DeviceID             string               `json:"deviceId,omitempty"`
	DeviceToken          string               `json:"deviceToken,omitempty"`
	ProtocolVersion      int                  `json:"protocolVersion,omitempty"`
	ApprovedCapabilities []string             `json:"approvedCapabilities,omitempty"`
	DisplayName          string               `json:"displayName,omitempty"`
	Platform             string               `json:"platform,omitempty"`
	WorkspaceDir         string                         `json:"workspaceDir,omitempty"`
	WorkspacePack        workspace.Pack                 `json:"workspacePack,omitempty"`
	MemoryMode           workspace.MemoryMode           `json:"memoryMode,omitempty"`
	McpServers           map[string]mcpfwd.ServerConfig `json:"mcpServers,omitempty"`
}

// Dir returns the Lucent runner config directory (~/.lucent on Unix, %APPDATA%\Lucent on Windows).
// LUCENT_CONFIG_DIR overrides both (tests / locked-down hosts).
func Dir() (string, error) {
	if override := os.Getenv("LUCENT_CONFIG_DIR"); override != "" {
		return override, nil
	}
	if runtime.GOOS == "windows" {
		base := os.Getenv("APPDATA")
		if base == "" {
			home, err := os.UserHomeDir()
			if err != nil {
				return "", err
			}
			base = filepath.Join(home, "AppData", "Roaming")
		}
		return filepath.Join(base, "Lucent"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".lucent"), nil
}

func path() (string, error) {
	dir, err := Dir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, fileName), nil
}

// Load reads runner.json if present; missing file yields empty defaults.
func Load() (*File, error) {
	file, err := path()
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		if os.IsNotExist(err) {
			return &File{}, nil
		}
		return nil, err
	}
	var cfg File
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

// Save writes the full config with restrictive permissions.
func Save(cfg *File) error {
	if cfg.ProtocolVersion == 0 && cfg.DeviceToken != "" {
		cfg.ProtocolVersion = protocolVersion
	}
	if cfg.WorkspacePack == "" {
		cfg.WorkspacePack = workspace.PackOpenClaw
	}
	if cfg.MemoryMode == "" {
		cfg.MemoryMode = workspace.MemoryBoth
	}
	if cfg.WorkspaceDir == "" {
		dir, err := workspace.DefaultDir()
		if err != nil {
			return err
		}
		cfg.WorkspaceDir = dir
	}
	dir, err := Dir()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	file, err := path()
	if err != nil {
		return err
	}
	raw, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(file, raw, 0o600)
}

// SaveDeviceAuth merges pairing credentials into existing prefs.
func SaveDeviceAuth(auth File) error {
	cfg, err := Load()
	if err != nil {
		return err
	}
	cfg.BaseURL = auth.BaseURL
	cfg.DeviceID = auth.DeviceID
	cfg.DeviceToken = auth.DeviceToken
	cfg.ProtocolVersion = auth.ProtocolVersion
	cfg.ApprovedCapabilities = auth.ApprovedCapabilities
	cfg.DisplayName = auth.DisplayName
	cfg.Platform = auth.Platform
	return Save(cfg)
}

// LoadDeviceAuth requires paired credentials.
func LoadDeviceAuth() (*File, error) {
	cfg, err := Load()
	if err != nil {
		return nil, err
	}
	if cfg.DeviceID == "" || cfg.DeviceToken == "" {
		return nil, fmt.Errorf("runner config missing device credentials")
	}
	return cfg, nil
}

// ApplyWorkspacePrefs updates pack/dir/memory without clearing device auth.
func ApplyWorkspacePrefs(dir string, pack workspace.Pack, mode workspace.MemoryMode) (*File, error) {
	cfg, err := Load()
	if err != nil {
		return nil, err
	}
	if dir != "" {
		cfg.WorkspaceDir = dir
	}
	cfg.WorkspacePack = pack
	cfg.MemoryMode = mode
	if err := Save(cfg); err != nil {
		return nil, err
	}
	return cfg, nil
}
