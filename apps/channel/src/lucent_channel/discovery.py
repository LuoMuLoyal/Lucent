"""Discover QwenPaw channel plugin ids from the synced plugins tree."""

from __future__ import annotations

import json
from pathlib import Path


def plugins_root() -> Path:
    """apps/channel/plugins (synced from upstream plugins/channel)."""
    return Path(__file__).resolve().parents[2] / "plugins"


def list_plugin_ids(root: Path | None = None) -> list[str]:
    """Return sorted channel plugin directory names that have plugin.json."""
    base = root or plugins_root()
    if not base.is_dir():
        return []
    ids: list[str] = []
    for child in sorted(base.iterdir()):
        if not child.is_dir():
            continue
        manifest = child / "plugin.json"
        if not manifest.is_file():
            continue
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            ids.append(child.name)
            continue
        ids.append(str(data.get("id") or child.name))
    return ids
