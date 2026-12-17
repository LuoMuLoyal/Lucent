package cli

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"runtime"
	"syscall"
	"time"

	"github.com/LuoMuLoyal/lucent/runner/internal/config"
	"github.com/LuoMuLoyal/lucent/runner/internal/invoke"
	"github.com/LuoMuLoyal/lucent/runner/internal/pair"
	"github.com/LuoMuLoyal/lucent/runner/internal/session"
	"github.com/LuoMuLoyal/lucent/runner/internal/workspace"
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
	root.AddCommand(newInitCommand())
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

func newInitCommand() *cobra.Command {
	var (
		workspaceDir string
		packName     string
		memoryName   string
	)
	cmd := &cobra.Command{
		Use:   "init",
		Short: "Seed the agent workspace (OpenClaw-compatible pack by default)",
		RunE: func(cmd *cobra.Command, _ []string) error {
			pack := workspace.ParsePack(packName)
			mode := workspace.ParseMemoryMode(memoryName)
			cfg, err := config.ApplyWorkspacePrefs(workspaceDir, pack, mode)
			if err != nil {
				return err
			}
			res, err := workspace.Seed(cfg.WorkspaceDir, pack)
			if err != nil {
				return err
			}
			fmt.Fprintf(
				cmd.OutOrStdout(),
				"workspace=%s pack=%s memory=%s written=%v skipped=%v\n",
				res.WorkspaceDir,
				res.Pack,
				mode,
				res.Written,
				res.Skipped,
			)
			return nil
		},
	}
	cmd.Flags().StringVar(&workspaceDir, "workspace", "", "Workspace directory (default ~/Luminous)")
	cmd.Flags().StringVar(&packName, "pack", string(workspace.PackOpenClaw), "Bootstrap pack: openclaw | minimal | none")
	cmd.Flags().StringVar(&memoryName, "memory", string(workspace.MemoryBoth), "Memory mode: none | local | mem0 | both")
	return cmd
}

func newPairCommand() *cobra.Command {
	var (
		baseURL      string
		code         string
		displayName  string
		platform     string
		workspaceDir string
		packName     string
		memoryName   string
		skipSeed     bool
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
			if err := config.SaveDeviceAuth(config.File{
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

			pack := workspace.ParsePack(packName)
			mode := workspace.ParseMemoryMode(memoryName)
			cfg, err := config.ApplyWorkspacePrefs(workspaceDir, pack, mode)
			if err != nil {
				return err
			}
			if !skipSeed {
				seeded, err := workspace.Seed(cfg.WorkspaceDir, pack)
				if err != nil {
					return err
				}
				fmt.Fprintf(
					cmd.OutOrStdout(),
					"workspace=%s pack=%s memory=%s written=%v skipped=%v\n",
					seeded.WorkspaceDir,
					seeded.Pack,
					mode,
					seeded.Written,
					seeded.Skipped,
				)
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
	cmd.Flags().StringVar(&workspaceDir, "workspace", "", "Workspace directory (default ~/Luminous)")
	cmd.Flags().StringVar(&packName, "pack", string(workspace.PackOpenClaw), "Bootstrap pack: openclaw | minimal | none")
	cmd.Flags().StringVar(&memoryName, "memory", string(workspace.MemoryBoth), "Memory mode: none | local | mem0 | both")
	cmd.Flags().BoolVar(&skipSeed, "skip-seed", false, "Skip workspace bootstrap after pairing")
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
			if auth.WorkspaceDir == "" {
				dir, err := workspace.DefaultDir()
				if err != nil {
					return err
				}
				auth.WorkspaceDir = dir
			}
			fmt.Fprintf(
				cmd.OutOrStdout(),
				"connecting deviceId=%s baseURL=%s workspace=%s pack=%s memory=%s\n",
				auth.DeviceID,
				auth.BaseURL,
				auth.WorkspaceDir,
				auth.WorkspacePack,
				auth.MemoryMode,
			)
			ctx, stop := signal.NotifyContext(cmd.Context(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			logger := slog.New(slog.NewTextHandler(cmd.ErrOrStderr(), &slog.HandlerOptions{
				Level: slog.LevelInfo,
			}))
			return session.RunWithReconnect(ctx, auth, logger)
		},
	}
}

func detectPlatform() string {
	return runtime.GOOS
}
