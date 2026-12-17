package sysrun

import (
	"os"
	"strings"
)

// Blocked override keys (subset of OpenClaw host-env-security-policy.json).
// PATH overrides are always rejected (blockPathOverrides=true posture).
var blockedOverrideKeys = map[string]struct{}{
	"PATH": {}, "Path": {}, "path": {},
	"LD_PRELOAD": {}, "LD_LIBRARY_PATH": {}, "DYLD_INSERT_LIBRARIES": {},
	"NODE_OPTIONS": {}, "NODE_PATH": {},
	"PYTHONHOME": {}, "PYTHONPATH": {}, "PYTHONBREAKPOINT": {},
	"PERL5LIB": {}, "PERL5OPT": {}, "RUBYLIB": {}, "RUBYOPT": {},
	"BASH_ENV": {}, "ENV": {}, "SHELLOPTS": {}, "BASHOPTS": {},
	"IFS": {}, "PS4": {}, "SHELL": {},
	"GIT_EDITOR": {}, "GIT_EXTERNAL_DIFF": {}, "GIT_DIR": {}, "GIT_WORK_TREE": {},
	"SSLKEYLOGFILE": {},
	"JAVA_TOOL_OPTIONS": {}, "_JAVA_OPTIONS": {}, "JDK_JAVA_OPTIONS": {},
	"DOTNET_STARTUP_HOOKS": {},
	"GCONV_PATH": {}, "GLIBC_TUNABLES": {},
}

var portableEnvKey = func(key string) bool {
	if key == "" {
		return false
	}
	for i, r := range key {
		if i == 0 {
			if !((r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || r == '_') {
				return false
			}
			continue
		}
		if !((r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_') {
			return false
		}
	}
	return true
}

// SanitizeEnv merges process env with overrides, rejecting blocked/invalid keys.
// OpenClaw: sanitizeHostExecEnv / sanitizeSystemRunEnvOverrides (subset).
func SanitizeEnv(overrides map[string]string) (env []string, rejectedBlocked, rejectedInvalid []string) {
	base := os.Environ()
	out := make(map[string]string, len(base)+len(overrides))
	for _, kv := range base {
		k, v, ok := strings.Cut(kv, "=")
		if !ok {
			continue
		}
		if _, blocked := blockedOverrideKeys[k]; blocked {
			// Drop dangerous inherited keys when we can identify them by exact name.
			// PATH is kept from the host (blockPathOverrides only blocks overrides).
			if strings.EqualFold(k, "PATH") {
				out[k] = v
				continue
			}
			continue
		}
		out[k] = v
	}
	for k, v := range overrides {
		if !portableEnvKey(k) {
			rejectedInvalid = append(rejectedInvalid, k)
			continue
		}
		if _, blocked := blockedOverrideKeys[k]; blocked || strings.EqualFold(k, "PATH") {
			rejectedBlocked = append(rejectedBlocked, k)
			continue
		}
		out[k] = v
	}
	env = make([]string, 0, len(out))
	for k, v := range out {
		env = append(env, k+"="+v)
	}
	return env, rejectedBlocked, rejectedInvalid
}

func envOverrideRejectionMessage(blocked, invalid []string) string {
	parts := make([]string, 0, 2)
	if len(blocked) > 0 {
		parts = append(parts, "blocked override keys: "+strings.Join(blocked, ", "))
	}
	if len(invalid) > 0 {
		parts = append(parts, "invalid non-portable override keys: "+strings.Join(invalid, ", "))
	}
	return "SYSTEM_RUN_DENIED: environment override rejected (" + strings.Join(parts, "; ") + ")"
}
