package cli

import (
	"context"
	"fmt"
	"runtime"
	"time"

	"github.com/LuoMuLoyal/lucent/runner/internal/config"
	"github.com/LuoMuLoyal/lucent/runner/internal/invoke"
	"github.com/LuoMuLoyal/lucent/runner/internal/pair"
	"github.com/spf13/cobra"
)

// NewRoot builds the lucent-runner command tree.
func NewRoot() *cobra.Command {
	root := &cobra.Command{
		Use:           "lucent-runner",
		Short:         "Lucent on-device execution host (CI-style runner)",
		SilenceUsage:  true,
		SilenceErrors: true,
	}
	root.AddCommand(newVersionCommand())
	root.AddCommand(newPairCommand())
	root.AddCommand(newRunCommand())
	return root
}

func newVersionCommand() *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "Print lucent-runner version",
		Run: func(cmd *cobra.Command, _ []string) {
			fmt.Fprintln(cmd.OutOrStdout(), "lucent-runner 0.0.0-dev")
		},
	}
}

func newPairCommand() *cobra.Command {
	var (
		baseURL     string
		code        string
		displayName string
		platform    string
	)
	cmd := &cobra.Command{
		Use:   "pair",
		Short: "Exchange a one-time pairing code for a device token",
		RunE: func(cmd *cobra.Command, _ []string) error {
			if baseURL == "" || code == "" {
				return fmt.Errorf("both --base-url and --code are required")
			}
			ctx, cancel := context.WithTimeout(cmd.Context(), 30*time.Second)
			defer cancel()
			client := &pair.Client{BaseURL: baseURL}
			res, err := client.Pair(ctx, pair.Request{
				Code:            code,
				DisplayName:     displayName,
				Platform:        platform,
				Capabilities:    invoke.DefaultDeclared,
				ProtocolVersion: 1,
			})
			if err != nil {
				return err
			}
			if err := config.SaveDeviceAuth(config.DeviceAuth{
				BaseURL:              baseURL,
				DeviceID:             res.DeviceID,
				DeviceToken:          res.DeviceToken,
				ProtocolVersion:      res.ProtocolVersion,
				ApprovedCapabilities: res.ApprovedCapabilities,
				DisplayName:          displayName,
				Platform:             platform,
			}); err != nil {
				return err
			}
			dir, _ := config.Dir()
			fmt.Fprintf(
				cmd.OutOrStdout(),
				"paired deviceId=%s protocol=%d config=%s\n",
				res.DeviceID,
				res.ProtocolVersion,
				dir,
			)
			return nil
		},
	}
	cmd.Flags().StringVar(&baseURL, "base-url", "", "Lucent API base (e.g. https://lucent.example/api/v1)")
	cmd.Flags().StringVar(&code, "code", "", "One-time pairing code from Lucent")
	cmd.Flags().StringVar(&displayName, "name", "lucent-runner", "Device display name")
	cmd.Flags().StringVar(&platform, "platform", detectPlatform(), "Platform label reported to Lucent")
	return cmd
}

func newRunCommand() *cobra.Command {
	return &cobra.Command{
		Use:   "run",
		Short: "Connect outbound to Lucent and serve invoke requests",
		RunE: func(cmd *cobra.Command, _ []string) error {
			auth, err := config.LoadDeviceAuth()
			if err != nil {
				return fmt.Errorf("not paired: %w (run lucent-runner pair first)", err)
			}
			fmt.Fprintf(
				cmd.OutOrStdout(),
				"run stub: deviceId=%s baseURL=%s — outbound WSS not wired yet\n",
				auth.DeviceID,
				auth.BaseURL,
			)
			return nil
		},
	}
}

func detectPlatform() string {
	return runtime.GOOS
}
