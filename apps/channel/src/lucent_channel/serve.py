"""Long-running sidecar: ChannelManager + health + sidecar-config + outbound."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
from pathlib import Path
from typing import Any

from lucent_channel.bootstrap import bootstrap_channel_runtime
from lucent_channel.discovery import list_plugin_ids, plugins_root
from lucent_channel.lucent_client import LucentChannelClient
from lucent_channel.plugin_gate import run_plugin_gate
from lucent_channel.runtime import (
    ChannelRuntime,
    send_outbound,
    start_channel_runtime,
)

logger = logging.getLogger("lucent_channel.serve")


def _require_sidecar_secret(provided: str | None) -> None:
    """Reject when CHANNEL_SIDECAR_SECRET is unset or the header mismatches.

    Matches monolith `ChannelSidecarSecretGuard`: missing secret is not an
    open door.
    """
    from fastapi import HTTPException

    expected = (os.environ.get("CHANNEL_SIDECAR_SECRET") or "").strip()
    if not expected:
        raise HTTPException(
            status_code=403,
            detail="channel sidecar secret is not configured",
        )
    if (provided or "").strip() != expected:
        raise HTTPException(status_code=401, detail="invalid sidecar secret")


def _write_runtime_snapshot(
    *,
    home: Path,
    plugin_ids: list[str],
    sidecar: dict[str, Any] | None,
    gate_errors: tuple[str, ...],
    runtime: ChannelRuntime | None,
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
        "loadedPlugins": list(runtime.plugin_ids) if runtime else [],
        "startedChannels": list(runtime.started_keys) if runtime else [],
        "loadErrors": list(runtime.load_errors) if runtime else [],
        "startErrors": list(runtime.start_errors) if runtime else [],
        "managerChannels": [
            getattr(ch, "channel", type(ch).__name__)
            for ch in ((runtime.manager.channels if runtime else None) or [])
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
    bootstrap_channel_runtime()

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

    runtime = await start_channel_runtime(sidecar=sidecar, load_plugins=True)
    snapshot = _write_runtime_snapshot(
        home=home,
        plugin_ids=list_plugin_ids(root),
        sidecar=sidecar,
        gate_errors=gate.import_errors,
        runtime=runtime,
    )
    logger.info(
        "serve ready plugins=%s loaded=%s started=%s snapshot=%s",
        gate.discovered,
        len(runtime.plugin_ids),
        runtime.started_keys,
        snapshot,
    )

    from fastapi import FastAPI, Header, HTTPException
    from pydantic import BaseModel, Field
    import uvicorn

    app = FastAPI(title="lucent-channel", version="0.1.0")
    state: dict[str, Any] = {
        "pluginCount": gate.discovered,
        "sidecar": sidecar,
        "snapshot": str(snapshot),
        "runtime": runtime,
    }

    class SendBody(BaseModel):
        channel: str = Field(min_length=1, max_length=64)
        userId: str = Field(min_length=1, max_length=256)
        sessionId: str = Field(min_length=1, max_length=256)
        text: str = Field(min_length=1, max_length=8000)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        rt: ChannelRuntime | None = state.get("runtime")
        return {
            "ok": True,
            "pluginCount": state["pluginCount"],
            "loadedPlugins": list(rt.plugin_ids) if rt else [],
            "startedChannels": list(rt.started_keys) if rt else [],
            "enabledChannels": [
                item.get("channel")
                for item in (state.get("sidecar") or {}).get("items") or []
                if isinstance(item, dict)
            ],
            "managerChannelCount": len(
                (rt.manager.channels if rt else None) or []
            ),
            "startErrors": list(rt.start_errors) if rt else [],
        }

    @app.post("/internal/reload-config")
    async def reload_config(
        x_channel_sidecar_secret: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _require_sidecar_secret(x_channel_sidecar_secret)
        refreshed = await _poll_sidecar(client)
        state["sidecar"] = refreshed
        # Restart runtime against new config (stop old first).
        old: ChannelRuntime | None = state.get("runtime")
        if old is not None:
            await old.stop()
        new_rt = await start_channel_runtime(
            sidecar=refreshed,
            load_plugins=True,
        )
        state["runtime"] = new_rt
        path = _write_runtime_snapshot(
            home=home,
            plugin_ids=list_plugin_ids(root),
            sidecar=refreshed,
            gate_errors=(),
            runtime=new_rt,
        )
        state["snapshot"] = str(path)
        return {
            "ok": True,
            "enabled": len((refreshed or {}).get("items") or []),
            "started": list(new_rt.started_keys),
        }

    @app.post("/internal/send")
    async def internal_send(
        body: SendBody,
        x_channel_sidecar_secret: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _require_sidecar_secret(x_channel_sidecar_secret)

        rt: ChannelRuntime | None = state.get("runtime")
        if rt is None:
            raise HTTPException(status_code=503, detail="runtime not ready")
        try:
            await send_outbound(
                rt,
                channel=body.channel,
                user_id=body.userId,
                session_id=body.sessionId,
                text=body.text,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:  # noqa: BLE001
            logger.exception("outbound send failed")
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        return {"ok": True}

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
                    runtime=state.get("runtime"),
                )

    refresh_task = asyncio.create_task(refresh_loop())
    try:
        await server.serve()
    finally:
        refresh_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await refresh_task
        rt = state.get("runtime")
        if isinstance(rt, ChannelRuntime):
            await rt.stop()
