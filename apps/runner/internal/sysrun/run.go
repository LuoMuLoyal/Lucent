package sysrun

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
)

// OpenClaw invoke-run-command OUTPUT_CAP.
const OutputCap = 200_000

const (
	defaultTimeout = 60 * time.Second
	maxTimeout     = 10 * time.Minute
)

// Result mirrors OpenClaw RunResult for system.run invoke.result payload.
type Result struct {
	OK        bool   `json:"ok"`
	Code      string `json:"code,omitempty"`
	Message   string `json:"message,omitempty"`
	Reason    string `json:"reason,omitempty"`
	ExitCode  *int   `json:"exitCode,omitempty"`
	TimedOut  bool   `json:"timedOut,omitempty"`
	Success   bool   `json:"success,omitempty"`
	Stdout    string `json:"stdout,omitempty"`
	Stderr    string `json:"stderr,omitempty"`
	Error     string `json:"error,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
	PlanHash  string `json:"planHash,omitempty"`
}

// Run executes an argv command under local tier policy.
// Ported posture from OpenClaw handleSystemRunInvoke + runCommand (no pty / allowlist yet).
func Run(tier policy.Tier, params Params) Result {
	if len(params.Command) == 0 || params.Command[0] == "" {
		return Result{
			OK:      false,
			Code:    "INVALID_REQUEST",
			Message: "command argv is required",
		}
	}

	plan := PreparePlan(params)
	decision := policy.EvaluateSystemRun(tier, plan, priorDecision(params))
	switch decision {
	case policy.DecisionDeny:
		return Result{
			OK:      false,
			Code:    "SYSTEM_RUN_DENIED",
			Message: "SYSTEM_RUN_DENIED: security=deny",
			Reason:  "security=deny",
			PlanHash: plan.Fingerprint,
		}
	case policy.DecisionAsk:
		return Result{
			OK:       false,
			Code:     "SYSTEM_RUN_DENIED",
			Message:  "SYSTEM_RUN_DENIED: approval-required",
			Reason:   "approval-required",
			PlanHash: plan.Fingerprint,
		}
	}

	env, blocked, invalid := SanitizeEnv(params.Env)
	if len(blocked) > 0 || len(invalid) > 0 {
		return Result{
			OK:       false,
			Code:     "SYSTEM_RUN_DENIED",
			Message:  envOverrideRejectionMessage(blocked, invalid),
			Reason:   "security=deny",
			PlanHash: plan.Fingerprint,
		}
	}

	cwd := params.Cwd
	if cwd == "" {
		cwd, _ = os.Getwd()
	}
	absCwd, err := filepath.Abs(cwd)
	if err != nil {
		return Result{OK: false, Code: "SYSTEM_RUN_DENIED", Message: err.Error(), Reason: "cwd-unavailable", PlanHash: plan.Fingerprint}
	}
	info, err := os.Stat(absCwd)
	if err != nil || !info.IsDir() {
		msg := "node exec working directory does not exist on the node host: " + absCwd
		if err == nil {
			msg = "node exec working directory is not a directory on the node host: " + absCwd
		}
		return Result{OK: false, Code: "SYSTEM_RUN_DENIED", Message: msg, Reason: "cwd-unavailable", PlanHash: plan.Fingerprint}
	}

	timeout := defaultTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
		if timeout > maxTimeout {
			timeout = maxTimeout
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, params.Command[0], params.Command[1:]...)
	cmd.Dir = absCwd
	cmd.Env = env

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &limitedWriter{buf: &stdout, cap: OutputCap}
	cmd.Stderr = &limitedWriter{buf: &stderr, cap: OutputCap}

	runErr := cmd.Run()
	timedOut := errors.Is(ctx.Err(), context.DeadlineExceeded)
	exitCode := 0
	var exitPtr *int
	if cmd.ProcessState != nil {
		exitCode = cmd.ProcessState.ExitCode()
		exitPtr = &exitCode
	} else if runErr != nil && !timedOut {
		exitCode = 1
		exitPtr = &exitCode
	}

	outTrunc := stdout.Len() >= OutputCap
	errTrunc := stderr.Len() >= OutputCap
	success := runErr == nil && !timedOut && exitCode == 0

	errMsg := ""
	if timedOut {
		errMsg = "command timed out"
	} else if runErr != nil {
		var ee *exec.ExitError
		if !errors.As(runErr, &ee) {
			errMsg = runErr.Error()
		}
	}

	return Result{
		OK:        true,
		ExitCode:  exitPtr,
		TimedOut:  timedOut,
		Success:   success,
		Stdout:    stdout.String(),
		Stderr:    stderr.String(),
		Error:     errMsg,
		Truncated: outTrunc || errTrunc,
		PlanHash:  plan.Fingerprint,
	}
}

type limitedWriter struct {
	buf *bytes.Buffer
	cap int
}

func (w *limitedWriter) Write(p []byte) (int, error) {
	remaining := w.cap - w.buf.Len()
	if remaining <= 0 {
		return len(p), nil
	}
	if len(p) > remaining {
		_, _ = w.buf.Write(p[:remaining])
		return len(p), nil
	}
	return w.buf.Write(p)
}
