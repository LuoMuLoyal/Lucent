package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
)

const (
	protocolVersion = 1
	fileName        = "runner.json"
)

// DeviceAuth is persisted after a successful pair (OpenClaw device-token posture).
// Only read from this fixed config directory — never from cwd/.env.
type DeviceAuth struct {
	BaseURL              string   `json:"baseUrl"`
	DeviceID             string   `json:"deviceId"`
	DeviceToken          string   `json:"deviceToken"`
	ProtocolVersion      int      `json:"protocolVersion"`
	ApprovedCapabilities []string `json:"approvedCapabilities"`
	DisplayName          string   `json:"displayName"`
	Platform             string   `json:"platform"`
}

// Dir returns the Lucent runner config directory (~/.lucent on Unix, %APPDATA%\Lucent on Windows).
func Dir() (string, error) {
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

// SaveDeviceAuth writes pairing credentials with restrictive permissions.
func SaveDeviceAuth(auth DeviceAuth) error {
	if auth.ProtocolVersion == 0 {
		auth.ProtocolVersion = protocolVersion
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
	raw, err := json.MarshalIndent(auth, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(file, raw, 0o600)
}

// LoadDeviceAuth reads saved pairing credentials.
func LoadDeviceAuth() (*DeviceAuth, error) {
	file, err := path()
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var auth DeviceAuth
	if err := json.Unmarshal(raw, &auth); err != nil {
		return nil, err
	}
	if auth.DeviceID == "" || auth.DeviceToken == "" {
		return nil, fmt.Errorf("runner config missing device credentials")
	}
	return &auth, nil
}
