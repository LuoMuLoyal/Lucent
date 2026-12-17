"""CI / smoke: discover 18 channel plugins and import their entry drivers."""

from __future__ import annotations

import importlib
import json
import sys
from dataclasses import dataclass
from pathlib import Path

from lucent_channel.bootstrap import ensure_runtime_dirs, skip_console_builtin
from lucent_channel.discovery import list_plugin_ids, plugins_root


@dataclass(frozen=True)
class PluginGateItem:
    plugin_id: str
    directory: str
    channel_key: str
    entry_module: str
    entry_qualname: str


@dataclass(frozen=True)
class PluginGateReport:
    expected: int
    discovered: int
    items: tuple[PluginGateItem, ...]
    import_errors: tuple[str, ...]


def _read_channel_entry(plugin_dir: Path) -> tuple[str, str, str]:
    channel_json = plugin_dir / "channel.json"
    data = json.loads(channel_json.read_text(encoding="utf-8"))
    entry = data.get("entrypoint") or {}
    module = str(entry.get("module") or "").strip()
    qualname = str(entry.get("qualname") or "").strip()
    key = str(data.get("channel_key") or plugin_dir.name).strip()
    if not module or not qualname:
        raise ValueError(f"{plugin_dir.name}: channel.json missing entrypoint")
    return key, module, qualname


def collect_gate_items(root: Path | None = None) -> list[PluginGateItem]:
    base = root or plugins_root()
    items: list[PluginGateItem] = []
    for child in sorted(base.iterdir()):
        if not child.is_dir() or not (child / "plugin.json").is_file():
            continue
        plugin = json.loads((child / "plugin.json").read_text(encoding="utf-8"))
        plugin_id = str(plugin.get("id") or child.name)
        channel_key, module, qualname = _read_channel_entry(child)
        items.append(
            PluginGateItem(
                plugin_id=plugin_id,
                directory=child.name,
                channel_key=channel_key,
                entry_module=module,
                entry_qualname=qualname,
            )
        )
    return items


def run_plugin_gate(*, expect: int = 18) -> PluginGateReport:
    """Discover synced plugins, import each driver class, assert count."""
    ensure_runtime_dirs()
    skip_console_builtin()

    from qwenpaw.plugins.discovery import discover_plugins

    root = plugins_root()
    discovered = discover_plugins([root])
    discovered_count = len(getattr(discovered, "plugins", ()) or ())
    ids = list_plugin_ids(root)
    items = collect_gate_items(root)

    errors: list[str] = []
    if discovered_count != expect:
        errors.append(
            f"discover_plugins count={discovered_count}, expected={expect}"
        )
    if len(ids) != expect:
        errors.append(f"list_plugin_ids count={len(ids)}, expected={expect}")
    if len(items) != expect:
        errors.append(f"gate items count={len(items)}, expected={expect}")

    for item in items:
        plugin_dir = root / item.directory
        path = str(plugin_dir.resolve())
        if path not in sys.path:
            sys.path.insert(0, path)
        try:
            mod = importlib.import_module(item.entry_module)
            cls = getattr(mod, item.entry_qualname)
            if cls is None:
                errors.append(
                    f"{item.plugin_id}: {item.entry_qualname} is None"
                )
        except Exception as exc:  # noqa: BLE001 — collect all failures
            errors.append(
                f"{item.plugin_id}: import {item.entry_module}."
                f"{item.entry_qualname} failed: {exc}"
            )

    return PluginGateReport(
        expected=expect,
        discovered=discovered_count,
        items=tuple(items),
        import_errors=tuple(errors),
    )
