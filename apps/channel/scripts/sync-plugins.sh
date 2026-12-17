#!/usr/bin/env bash
# Copy plugins/channel from the pinned QwenPaw tag into ./plugins.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
python scripts/sync_plugins.py
