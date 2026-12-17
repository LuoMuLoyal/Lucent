package mcpfwd

// ServerConfig is a Claude/Cursor-style stdio MCP server entry.
// Lucent connectors reject stdio in the cloud; the runner owns local stdio.
type ServerConfig struct {
	Command string            `json:"command"`
	Args    []string          `json:"args,omitempty"`
	Env     map[string]string `json:"env,omitempty"`
	Cwd     string            `json:"cwd,omitempty"`
	Enabled *bool             `json:"enabled,omitempty"`
}

func (c ServerConfig) isEnabled() bool {
	if c.Enabled == nil {
		return true
	}
	return *c.Enabled
}
