package sysrun

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"sort"

	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
)

// Params is the invoke payload for command system.run.
// OpenClaw: SystemRunParams in invoke-types.ts (argv form only in this slice).
type Params struct {
	Command          []string          `json:"command"`
	RawCommand       string            `json:"rawCommand,omitempty"`
	Cwd              string            `json:"cwd,omitempty"`
	Env              map[string]string `json:"env,omitempty"`
	TimeoutMs        int               `json:"timeoutMs,omitempty"`
	ApprovalDecision string            `json:"approvalDecision,omitempty"`
	Approved         *bool             `json:"approved,omitempty"`
}

// Fingerprint builds the approval-bound plan id (argv + cwd + sorted env).
func Fingerprint(argv []string, cwd string, env map[string]string) string {
	type payload struct {
		Argv []string          `json:"argv"`
		Cwd  string            `json:"cwd"`
		Env  map[string]string `json:"env"`
	}
	normalized := map[string]string{}
	keys := make([]string, 0, len(env))
	for k := range env {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		normalized[k] = env[k]
	}
	raw, _ := json.Marshal(payload{Argv: argv, Cwd: cwd, Env: normalized})
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// PreparePlan builds a policy.ExecPlan from invoke params.
func PreparePlan(params Params) policy.ExecPlan {
	return policy.ExecPlan{
		Argv:        append([]string(nil), params.Command...),
		Cwd:         params.Cwd,
		RawCommand:  params.RawCommand,
		Fingerprint: Fingerprint(params.Command, params.Cwd, params.Env),
	}
}

func priorDecision(params Params) policy.Decision {
	// Only honor Lucent-injected approvalDecision (after server-side grant).
	// Model-supplied `approved=true` must never unlock ask-tier runs.
	if params.ApprovalDecision != "" {
		return policy.Decision(params.ApprovalDecision)
	}
	return ""
}
