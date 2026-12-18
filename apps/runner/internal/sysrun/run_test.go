package sysrun

import (
	"runtime"
	"testing"

	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
)

func TestRunEchoFullTier(t *testing.T) {
	argv := []string{"echo", "hi"}
	if runtime.GOOS == "windows" {
		argv = []string{"cmd", "/C", "echo hi"}
	}
	res := Run(policy.TierFull, Params{Command: argv, TimeoutMs: 5000})
	if !res.OK || !res.Success {
		t.Fatalf("%+v", res)
	}
	if res.PlanHash == "" {
		t.Fatal("missing plan hash")
	}
}

func TestRunAskRequiresApproval(t *testing.T) {
	argv := []string{"echo", "hi"}
	if runtime.GOOS == "windows" {
		argv = []string{"cmd", "/C", "echo hi"}
	}
	res := Run(policy.TierAsk, Params{Command: argv})
	if res.OK || res.Reason != "approval-required" {
		t.Fatalf("%+v", res)
	}
	res = Run(policy.TierAsk, Params{
		Command:          argv,
		ApprovalDecision: string(policy.DecisionAllowOnce),
		TimeoutMs:        5000,
	})
	if !res.OK || !res.Success {
		t.Fatalf("%+v", res)
	}
	// Model-style approved=true must not unlock ask-tier runs.
	approved := true
	res = Run(policy.TierAsk, Params{Command: argv, Approved: &approved, TimeoutMs: 5000})
	if res.OK || res.Reason != "approval-required" {
		t.Fatalf("approved bool must be ignored: %+v", res)
	}
}

func TestRunRestrictedDenied(t *testing.T) {
	res := Run(policy.TierRestricted, Params{Command: []string{"echo", "x"}})
	if res.OK || res.Reason != "security=deny" {
		t.Fatalf("%+v", res)
	}
}

func TestSanitizeEnvBlocksPATH(t *testing.T) {
	_, blocked, _ := SanitizeEnv(map[string]string{"PATH": "/evil"})
	if len(blocked) == 0 {
		t.Fatal("expected PATH blocked")
	}
}

func TestWhich(t *testing.T) {
	bin := "go"
	if runtime.GOOS == "windows" {
		bin = "cmd"
	}
	res := Which(WhichParams{Bin: bin})
	if !res.OK || res.Path == "" {
		t.Fatalf("%+v", res)
	}
}
