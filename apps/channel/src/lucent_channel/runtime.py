"""ChannelManager lifecycle for the Lucent sidecar.

Seeds synced ``plugins/`` via QwenPaw ``seed_bundled_channel`` (no agentscope
dependency admit), builds workspace config from Lucent sidecar-config, then
``start_all`` / ``start_one`` for enabled bots. Outbound uses
``ChannelManager.send_text``.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from lucent_channel.bootstrap import bootstrap_channel_runtime, channel_root
from lucent_channel.discovery import (
    list_plugin_ids,
    list_synced_plugins,
    plugins_root,
)
from lucent_channel.echo import echo_process
from lucent_channel.process import lucent_process

logger = logging.getLogger("lucent_channel.runtime")


@dataclass
class ChannelRuntime:
    """Owns one ChannelManager + loaded plugin ids."""

    manager: Any
    plugin_ids: list[str] = field(default_factory=list)
    started_keys: list[str] = field(default_factory=list)
    load_errors: list[str] = field(default_factory=list)
    start_errors: list[str] = field(default_factory=list)

    async def stop(self) -> None:
        mgr = self.manager
        if mgr is None:
            return
        stop = getattr(mgr, "stop_all", None)
        if callable(stop):
            await stop()


def _pick_process():
    from lucent_channel.lucent_client import LucentChannelClient

    client = LucentChannelClient()
    if client.configured:
        return lucent_process
    return echo_process


def _channels_map_from_sidecar(sidecar: dict[str, Any] | None) -> dict[str, Any]:
    """Map Lucent sidecar items → QwenPaw channels config dict."""
    out: dict[str, Any] = {}
    for item in (sidecar or {}).get("items") or []:
        if not isinstance(item, dict):
            continue
        key = str(item.get("channel") or "").strip().lower()
        if not key:
            continue
        secrets = item.get("secrets") if isinstance(item.get("secrets"), dict) else {}
        config = item.get("config") if isinstance(item.get("config"), dict) else {}
        out[key] = {"enabled": True, **dict(config), **dict(secrets)}
    return out


def _workspace_config(channels: dict[str, Any]) -> Any:
    """Lightweight workspace config (avoid full QwenPaw Config / LoopConfig)."""
    return SimpleNamespace(
        language="zh",
        channels=channels,
        show_tool_details=False,
        plugins={},
    )


def _configure_channel_runtime() -> None:
    """Host-owned ChannelRuntimeSettings (admit all official keys)."""
    from qwenpaw.plugins.channel_bootstrap import resolve_default_channel_runtime
    from qwenpaw.plugins.registry import PluginRegistry

    registry = PluginRegistry()
    if getattr(registry, "channel_runtime", None) is not None:
        return
    settings = resolve_default_channel_runtime(
        provision=True,
        load_send_policy=False,
    )
    registry.configure_channel_runtime(settings)


async def _load_synced_plugins() -> tuple[list[str], list[str]]:
    """Seed or load each synced plugin into PluginRegistry."""
    from qwenpaw.plugins.loader import PluginLoader

    _configure_channel_runtime()

    install_dir = channel_root() / ".qwenpaw-home" / "installed-plugins"
    install_dir.mkdir(parents=True, exist_ok=True)
    loader = PluginLoader([install_dir])

    loaded: list[str] = []
    errors: list[str] = []
    for synced in list_synced_plugins():
        plugin_id = synced.plugin_id
        path = synced.path
        try:
            installed = loader.find_installed_plugin_dir(plugin_id)
            if installed is None:
                await loader.seed_bundled_channel(
                    path,
                    config={"enabled": True},
                )
            elif plugin_id not in getattr(loader, "_loaded_plugins", {}):
                async with loader.plugin_lifecycle(plugin_id):
                    await loader.load_installed_unlocked(plugin_id)
            loaded.append(plugin_id)
            logger.info("plugin ready id=%s dir=%s", plugin_id, synced.directory)
        except Exception as exc:  # noqa: BLE001
            msg = f"{plugin_id}: {type(exc).__name__}: {exc}"
            errors.append(msg)
            logger.exception("plugin load failed id=%s", plugin_id)
    return loaded, errors


async def start_channel_runtime(
    *,
    sidecar: dict[str, Any] | None = None,
    load_plugins: bool = True,
) -> ChannelRuntime:
    """Bootstrap → seed plugins → ChannelManager → start_all / start_one."""
    bootstrap_channel_runtime()

    load_errors: list[str] = []
    loaded: list[str] = []
    if load_plugins:
        loaded, load_errors = await _load_synced_plugins()

    channels = _channels_map_from_sidecar(sidecar)
    # Keys are channel_key (usually folder name); plugin.json id may differ
    # (e.g. azure_bot vs azure-bot).
    for synced in list_synced_plugins():
        channels.setdefault(synced.directory, {"enabled": False})

    cfg = _workspace_config(channels)
    process = _pick_process()
    workspace = channel_root() / ".qwenpaw-home" / "workspace"
    workspace.mkdir(parents=True, exist_ok=True)

    from qwenpaw.app.channels.manager import ChannelManager

    manager = ChannelManager.from_config(
        process,
        cfg,
        workspace_dir=workspace,
        defer_process_channels=True,
    )
    manager._workspace_config = cfg
    manager._process = process

    await manager.start_all()

    started: list[str] = []
    start_errors: list[str] = []
    enabled = [
        key
        for key, value in channels.items()
        if isinstance(value, dict) and value.get("enabled")
    ]
    start_one = getattr(manager, "start_one", None)
    for key in enabled:
        if not callable(start_one):
            start_errors.append(f"{key}: start_one unavailable")
            continue
        try:
            await start_one(key, cfg)
            started.append(key)
            logger.info("channel started key=%s", key)
        except Exception as exc:  # noqa: BLE001
            # Soft-fail: missing/invalid secrets must not kill the sidecar.
            start_errors.append(f"{key}: {type(exc).__name__}: {exc}")
            logger.exception("start_one failed channel=%s", key)

    return ChannelRuntime(
        manager=manager,
        plugin_ids=loaded,
        started_keys=started,
        load_errors=load_errors,
        start_errors=start_errors,
    )


async def send_outbound(
    runtime: ChannelRuntime,
    *,
    channel: str,
    user_id: str,
    session_id: str,
    text: str,
    meta: dict[str, Any] | None = None,
) -> None:
    """Delegate to ChannelManager.send_text."""
    mgr = runtime.manager
    if mgr is None:
        raise RuntimeError("channel runtime not started")
    await mgr.send_text(
        channel=channel,
        user_id=user_id,
        session_id=session_id,
        text=text,
        meta=meta,
    )
