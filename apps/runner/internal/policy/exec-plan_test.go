package policy

import "testing"

func TestEvaluateSystemRun(t *testing.T) {
	plan := ExecPlan{Argv: []string{"echo", "hi"}, Cwd: "/tmp"}

	if got := EvaluateSystemRun(TierRestricted, plan, ""); got != DecisionDeny {
		t.Fatalf("restricted: got %s", got)
	}
	if got := EvaluateSystemRun(TierAsk, plan, ""); got != DecisionAsk {
		t.Fatalf("ask: got %s", got)
	}
	if got := EvaluateSystemRun(TierFull, plan, ""); got != DecisionAllowOnce {
		t.Fatalf("full: got %s", got)
	}
	if got := EvaluateSystemRun(TierAsk, plan, DecisionAllowAlways); got != DecisionAllowAlways {
		t.Fatalf("prior allow-always: got %s", got)
	}
}
