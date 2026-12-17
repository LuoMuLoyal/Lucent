// Package sysrun hosts the OpenClaw system.run / system.which port subset.
//
// Source map (tmp/openclaw-main):
//   - src/node-host/invoke-system-run.ts
//   - src/node-host/invoke-system-run-plan.ts
//   - src/node-host/invoke-run-command.ts
//   - src/infra/host-env-security.ts (+ host-env-security-policy.json)
//
// First slice: argv exec + env sanitize + tier policy + output cap.
// Full allowlist / shell-wrapper / pty / binding revalidation come later.
package sysrun
