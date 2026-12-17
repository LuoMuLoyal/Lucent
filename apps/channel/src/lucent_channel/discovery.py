"""Discover QwenPaw channel plugin ids from the synced plugins tree."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class SyncedPlugin:
    """One synced plugin directory + manifest id."""

    directory: str
    plugin_id: str
    path: Path


def plugins_root() -> Path:
    """apps/channel/plugins (synced from upstream plugins/channel)."""
    return Path(__file__).resolve().parents[2] / "plugins"


def list_synced_plugins(root: Path | None = None) -> list[SyncedPlugin]:
    """Return synced plugin dirs (folder may differ from plugin.json id)."""
    base = root or plugins_root()
    if not base.is_dir():
        return []
    out: list[SyncedPlugin] = []
    for child in sorted(base.iterdir()):
        if not child.is_dir():
            continue
        manifest = child / "plugin.json"
        if not manifest.is_file():
            continue
        plugin_id = child.name
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
            plugin_id = str(data.get("id") or child.name)
        except (OSError, json.JSONDecodeError):
            pass
        out.append(
            SyncedPlugin(
                directory=child.name,
                plugin_id=plugin_id,
                path=child,
            )
        )
    return out


def list_plugin_ids(root: Path | None = None) -> list[str]:
    """Return sorted channel plugin ids (from plugin.json when present)."""
    return [item.plugin_id for item in list_synced_plugins(root)]
