"""Process-wide QwenPaw bootstrap for Lucent (no Console / agentscope)."""

from __future__ import annotations

import os
from pathlib import Path


def channel_root() -> Path:
    """`apps/channel` (plugins/ lives here)."""
    return Path(__file__).resolve().parents[2]


def ensure_runtime_dirs() -> Path:
    """Writable QwenPaw scratch under ``apps/channel/.qwenpaw-home``.

    Also points ``QWENPAW_WORKING_DIR`` at ``apps/channel`` so
    ``PLUGINS_DIR`` resolves to the synced ``plugins/`` tree.
    """
    root = channel_root()
    home = root / ".qwenpaw-home"
    home.mkdir(parents=True, exist_ok=True)
    dep = home / "dependency-environments"
    dep.mkdir(parents=True, exist_ok=True)

    # Keep WORKING_DIR on the package root so PLUGINS_DIR == apps/channel/plugins.
    if not os.environ.get("QWENPAW_WORKING_DIR", "").strip():
        os.environ["QWENPAW_WORKING_DIR"] = str(root)
    if not os.environ.get("QWENPAW_DEPENDENCY_STATE_DIR", "").strip():
        os.environ["QWENPAW_DEPENDENCY_STATE_DIR"] = str(dep.resolve())
    return Path(os.environ["QWENPAW_WORKING_DIR"]).expanduser().resolve()


def skip_console_builtin() -> None:
    """Drop the required ``console`` builtin (pulls agentscope via chats).

    Lucent only runs ``plugins/channel/*``; Console is not a product surface.
    Must run before ``get_channel_registry`` / ``ChannelManager``.
    """
    import qwenpaw.app.channels.registry as registry

    registry._BUILTIN_SPECS = {}
    registry._REQUIRED_CHANNEL_KEYS = frozenset()
    registry.clear_builtin_channel_cache()
