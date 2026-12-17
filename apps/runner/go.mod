// lucent-runner — user-machine execution host (CI self-hosted runner metaphor).
//
// Module path last segment must be `runner` so Turborepo names the package
// correctly (same convention as apps/orchestrator).
module github.com/LuoMuLoyal/lucent/runner

go 1.26.2

require github.com/spf13/cobra v1.10.1

require (
	github.com/coder/websocket v1.8.14 // indirect
	github.com/inconshreveable/mousetrap v1.1.0 // indirect
	github.com/spf13/pflag v1.0.9 // indirect
)
