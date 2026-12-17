// lucent-runner entry — pairs with Lucent and keeps an outbound session.
//
// Tool surface (fs / shell / local MCP) is ported from OpenClaw node-host;
// see ../VENDOR.md. This binary must not hold Lucent DB/Redis credentials.
package main

import (
	"fmt"
	"os"

	"github.com/LuoMuLoyal/lucent/runner/internal/cli"
)

func main() {
	if err := cli.NewRoot().Execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
