"""Process-wide QwenPaw bootstrap for Lucent (no Console / real agentscope)."""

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


def install_im_runtime_shims() -> None:
    """Agentscope stub + empty tools cache + load_config shim.

    Must run before paths that construct ``Config`` or load plugins. Idempotent.
    Stub is installed *before* importing qwenpaw so ``__init__`` env load
    does not fail closed on missing agentscope.

    ``Config()`` pulls LoopConfig → agentscope.classifier (LLM gate catalog).
    Lucent never runs that loop; replace ``load_config`` with a lightweight
    namespace so PluginLoader / ChannelManager can start IM plugins.
    """
    from types import SimpleNamespace

    from lucent_channel.agentscope_stub import install_agentscope_stub

    install_agentscope_stub()

    # Avoid ``qwenpaw.agents.tools`` → real agentscope during ToolsConfig init.
    import qwenpaw.config.config as config_mod

    if config_mod._BUILTIN_TOOLS_CACHE is None:
        config_mod._BUILTIN_TOOLS_CACHE = {}

    import qwenpaw.config as config_pkg
    import qwenpaw.config.utils as config_utils

    if getattr(config_utils.load_config, "_lucent_shim", False):
        return

    def _lucent_load_config() -> SimpleNamespace:
        return SimpleNamespace(
            language="zh",
            channels={},
            plugins={},
            show_tool_details=False,
            tools=SimpleNamespace(builtin_tools={}),
            mcp=SimpleNamespace(clients={}, migration_version=0),
            models={},
            agents=SimpleNamespace(),
            security=SimpleNamespace(),
            heartbeat=SimpleNamespace(enabled=False),
            loop=SimpleNamespace(custom_modes={}),
        )

    _lucent_load_config._lucent_shim = True  # type: ignore[attr-defined]
    config_utils.load_config = _lucent_load_config
    config_pkg.load_config = _lucent_load_config


def skip_console_builtin() -> None:
    """Drop the required ``console`` builtin (pulls agentscope via chats).

    Lucent only runs ``plugins/channel/*``; Console is not a product surface.
    Must run before ``get_channel_registry`` / ``ChannelManager``.
    """
    import qwenpaw.app.channels.registry as registry

    registry._BUILTIN_SPECS = {}
    registry._REQUIRED_CHANNEL_KEYS = frozenset()
    registry.clear_builtin_channel_cache()


def bootstrap_channel_runtime() -> Path:
    """Dirs + agentscope stub + skip Console. Call once at process start."""
    work = ensure_runtime_dirs()
    install_im_runtime_shims()
    skip_console_builtin()
    return work
