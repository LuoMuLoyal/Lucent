/**
 * The five stable GitHub desktop download aliases, and the check that a URL is
 * one of them.
 *
 * Kept apart from `installCommands.ts` because both the install popover work and
 * the thank-you dialog need the check, and the dialog must not pull the command
 * strings into its module graph.
 */
const releaseDownloadBase = "https://github.com/JetBrains/thinkrail/releases/latest/download";

export interface DesktopArtifact {
  platform: "macos" | "windows" | "linux";
  architecture: "x64" | "arm64";
  artifact: string;
}

export const stableDesktopArtifacts: Record<string, DesktopArtifact> = {
  [`${releaseDownloadBase}/thinkrail-desktop-darwin-x64.dmg`]: {
    platform: "macos",
    architecture: "x64",
    artifact: "dmg",
  },
  [`${releaseDownloadBase}/thinkrail-desktop-darwin-arm64.dmg`]: {
    platform: "macos",
    architecture: "arm64",
    artifact: "dmg",
  },
  [`${releaseDownloadBase}/thinkrail-desktop-windows-x64.zip`]: {
    platform: "windows",
    architecture: "x64",
    artifact: "zip",
  },
  [`${releaseDownloadBase}/thinkrail-desktop-linux-x64.tar.gz`]: {
    platform: "linux",
    architecture: "x64",
    artifact: "tar.gz",
  },
  [`${releaseDownloadBase}/thinkrail-desktop-linux-arm64.tar.gz`]: {
    platform: "linux",
    architecture: "arm64",
    artifact: "tar.gz",
  },
};

export function desktopArtifactForUrl(url: string): DesktopArtifact | undefined {
  return stableDesktopArtifacts[url];
}