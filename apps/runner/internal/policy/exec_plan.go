package policy

// ExecPlan is the approval-bound command plan.
//
// Ported from OpenClaw `invoke-system-run-plan.ts` / system.run prepare flow:
// approve a normalized argv+cwd+env fingerprint, then execute that stored plan
// — never a later-mutated command string. See VENDOR.md.
type ExecPlan struct {
	Argv            []string
	Cwd             string
	RawCommand      string
	Fingerprint     string
	RequiresConfirm bool
}

// Decision mirrors OpenClaw exec ask outcomes used by system.run.
type Decision string

const (
	DecisionAllowOnce   Decision = "allow-once"
	DecisionAllowAlways Decision = "allow-always"
	DecisionDeny        Decision = "deny"
	DecisionAsk         Decision = "ask"
)

// Tier is the Lucent permission tier stored on RunnerDevice.
type Tier string

const (
	TierFull       Tier = "full"
	TierAsk        Tier = "ask"
	TierRestricted Tier = "restricted"
)

// EvaluateSystemRun decides whether a prepared plan may run locally.
// Semantics follow OpenClaw `evaluateSystemRunPolicy` / exec-policy layering;
// full allowlist + shell-wrapper checks land with the system.run port.
func EvaluateSystemRun(tier Tier, plan ExecPlan, prior Decision) Decision {
	if tier == TierRestricted {
		return DecisionDeny
	}
	if prior == DecisionAllowOnce || prior == DecisionAllowAlways {
		return prior
	}
	if tier == TierFull && !plan.RequiresConfirm {
		return DecisionAllowOnce
	}
	return DecisionAsk
}
