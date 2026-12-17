"""Long-running sidecar: health + sidecar-config poll + plugin discovery.

Full ``ChannelManager.start_all`` still needs a Console-free / agentscope-free
path through QwenPaw plugin load (Config tools). Until then this process:
- proves plugins are discoverable and drivers import
- pulls Lucent sidecar-config for enabled bots
- exposes ``/health`` for compose
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
from pathlib import Path
from typing import Any

from lucent_channel.bootstrap import ensure_runtime_dirs, skip_console_builtin
from lucent_channel.discovery import list_plugin_ids, plugins_root
from lucent_channel.lucent_client import LucentChannelClient
from lucent_channel.plugin_gate import run_plugin_gate

logger = logging.getLogger("lucent_channel.serve")


def _write_runtime_snapshot(
    *,
    home: Path,
    plugin_ids: list[str],
    sidecar: dict[str, Any] | None,
    gate_errors: tuple[str, ...],
) -> Path:
    path = home / "runtime-snapshot.json"
    payload = {
        "pluginIds": plugin_ids,
        "pluginCount": len(plugin_ids),
        "gateErrors": list(gate_errors),
        "sidecarConfigured": sidecar is not None,
        "enabledChannels": [
            item.get("channel")
            for item in (sidecar or {}).get("items") or []
            if isinstance(item, dict)
        ],
    }
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return path


async def _poll_sidecar(client: LucentChannelClient) -> dict[str, Any] | None:
    if not client.configured:
        logger.warning(
            "LUCENT_BASE_URL / CHANNEL_SIDECAR_SECRET unset; "
            "sidecar-config poll skipped"
        )
        return None
    try:
        return await client.sidecar_config()
    except Exception:  # noqa: BLE001
        logger.exception("sidecar-config poll failed")
        return None


async def run_serve(*, host: str = "0.0.0.0", port: int = 8787) -> None:
    ensure_runtime_dirs()
    skip_console_builtin()

    root = plugins_root()
    home = root.parent / ".qwenpaw-home"
    home.mkdir(parents=True, exist_ok=True)

    gate = run_plugin_gate()
    if gate.import_errors:
        for err in gate.import_errors:
            logger.error("plugin gate: %s", err)
        raise SystemExit(1)

    client = LucentChannelClient()
    sidecar = await _poll_sidecar(client)
    snapshot = _write_runtime_snapshot(
        home=home,
        plugin_ids=list_plugin_ids(root),
        sidecar=sidecar,
        gate_errors=gate.import_errors,
    )
    logger.info(
        "serve ready plugins=%s enabled=%s snapshot=%s",
        gate.discovered,
        len((sidecar or {}).get("items") or []),
        snapshot,
    )

    from fastapi import FastAPI
    import uvicorn

    app = FastAPI(title="lucent-channel", version="0.1.0")
    state: dict[str, Any] = {
        "pluginCount": gate.discovered,
        "sidecar": sidecar,
        "snapshot": str(snapshot),
    }

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "ok": True,
            "pluginCount": state["pluginCount"],
            "enabledChannels": [
                item.get("channel")
                for item in (state.get("sidecar") or {}).get("items") or []
                if isinstance(item, dict)
            ],
        }

    @app.post("/internal/reload-config")
    async def reload_config() -> dict[str, Any]:
        refreshed = await _poll_sidecar(client)
        state["sidecar"] = refreshed
        path = _write_runtime_snapshot(
            home=home,
            plugin_ids=list_plugin_ids(root),
            sidecar=refreshed,
            gate_errors=(),
        )
        state["snapshot"] = str(path)
        return {
            "ok": True,
            "enabled": len((refreshed or {}).get("items") or []),
        }

    config = uvicorn.Config(app, host=host, port=port, log_level="info")
    server = uvicorn.Server(config)

    async def refresh_loop() -> None:
        interval = float(os.environ.get("CHANNEL_CONFIG_POLL_SECONDS") or "60")
        while not server.should_exit:
            await asyncio.sleep(interval)
            refreshed = await _poll_sidecar(client)
            if refreshed is not None:
                state["sidecar"] = refreshed
                _write_runtime_snapshot(
                    home=home,
                    plugin_ids=list_plugin_ids(root),
                    sidecar=refreshed,
                    gate_errors=(),
                )

    refresh_task = asyncio.create_task(refresh_loop())
    try:
        await server.serve()
    finally:
        refresh_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await refresh_task
