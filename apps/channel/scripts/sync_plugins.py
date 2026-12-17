#!/usr/bin/env python3
"""Download plugins/channel from the pinned QwenPaw tag into ./plugins."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TAG = (ROOT / "UPSTREAM_TAG").read_text(encoding="utf-8").strip()
DEST = ROOT / "plugins"
REPO = "agentscope-ai/QwenPaw"
API_ROOT = f"plugins/channel"


def gh_api(path: str) -> object:
    env = os.environ.copy()
    env["NO_COLOR"] = "1"
    env["GH_FORCE_TTY"] = "0"
    proc = subprocess.run(
        ["gh", "api", path, "--jq", "."],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )
    return json.loads(proc.stdout)


def download_file(item: dict, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    url = item.get("download_url")
    if not url:
        # Fallback: contents API with base64 for small files
        detail = gh_api(f"repos/{REPO}/contents/{item['path']}?ref={TAG}")
        assert isinstance(detail, dict)
        import base64

        data = base64.b64decode(detail["content"])
        dest.write_bytes(data)
        return
    with urllib.request.urlopen(url, timeout=120) as resp:
        dest.write_bytes(resp.read())


def walk(api_path: str) -> None:
    items = gh_api(api_path)
    if isinstance(items, dict):
        items = [items]
    assert isinstance(items, list)
    for item in items:
        typ = item["type"]
        path = item["path"]
        rel = path.split("plugins/channel/", 1)[-1]
        dest = DEST / rel
        if typ == "dir":
            dest.mkdir(parents=True, exist_ok=True)
            print(f"DIR  {rel}", flush=True)
            walk(f"repos/{REPO}/contents/{path}?ref={TAG}")
        elif typ == "file":
            print(f"FILE {rel}", flush=True)
            download_file(item, dest)


def main() -> int:
    if DEST.exists():
        import shutil

        shutil.rmtree(DEST)
    DEST.mkdir(parents=True)
    print(f"syncing {REPO}@{TAG} → {DEST}", flush=True)
    walk(f"repos/{REPO}/contents/{API_ROOT}?ref={TAG}")
    dirs = sorted(p.name for p in DEST.iterdir() if p.is_dir())
    print(f"synced {len(dirs)} channel plugins: {', '.join(dirs)}", flush=True)
    expected = 18
    if len(dirs) < expected:
        print(
            f"warning: expected at least {expected} plugin dirs, got {len(dirs)}",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
