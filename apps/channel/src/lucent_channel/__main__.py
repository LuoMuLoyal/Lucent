"""CLI entry: lucent-channel."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def _ensure_qwenpaw_working_dir() -> Path:
    """Point QwenPaw scratch at a writable tree under this package.

    Upstream defaults to ``~/.qwenpaw`` (and on Windows also
    ``%USERPROFILE%\\.qwenpaw`` for dependency admission). Some accounts cannot
    create that path; echo/import smoke must not depend on it.
    """
    root = Path(__file__).resolve().parents[2] / ".qwenpaw-home"
    root.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("QWENPAW_WORKING_DIR", "").strip():
        os.environ["QWENPAW_WORKING_DIR"] = str(root)
    # Upstream dependency admission defaults to ~/.qwenpaw; override to a
    # package-local absolute dir (Windows ACLs often block creating ~/.qwenpaw).
    dep_root = root / "dependency-environments"
    dep_root.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("QWENPAW_DEPENDENCY_STATE_DIR", "").strip():
        os.environ["QWENPAW_DEPENDENCY_STATE_DIR"] = str(dep_root.resolve())
    return Path(os.environ["QWENPAW_WORKING_DIR"]).expanduser().resolve()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="lucent-channel",
        description="Lucent IM channel sidecar (QwenPaw transport)",
    )
    parser.add_argument(
        "--echo",
        action="store_true",
        help="Smoke: list synced plugins and import QwenPaw channel APIs",
    )
    parser.add_argument(
        "--list-plugins",
        action="store_true",
        help="Print synced plugin ids and exit",
    )
    args = parser.parse_args(argv)

    from lucent_channel.discovery import list_plugin_ids, plugins_root

    root = plugins_root()
    ids = list_plugin_ids(root)

    if args.list_plugins:
        if not ids:
            print(
                f"no plugins under {root}; run ./scripts/sync-plugins.sh",
                file=sys.stderr,
            )
            raise SystemExit(1)
        for plugin_id in ids:
            print(plugin_id)
        return

    if args.echo:
        work = _ensure_qwenpaw_working_dir()
        print(f"plugins_root={root}")
        print(f"plugin_count={len(ids)}")
        print(f"qwenpaw_working_dir={work}")
        for plugin_id in ids:
            print(f"  - {plugin_id}")
        if not ids:
            print(
                "warning: plugins tree empty; run ./scripts/sync-plugins.sh",
                file=sys.stderr,
            )

        # Full upstream import — proves the pinned qwenpaw install resolves.
        from qwenpaw.app.channels.base import BaseChannel, ProcessHandler
        from qwenpaw.app.channels.manager import ChannelManager
        from lucent_channel.echo import echo_process
        from lucent_channel.process import lucent_process

        _ = (
            BaseChannel,
            ProcessHandler,
            ChannelManager,
            echo_process,
            lucent_process,
        )
        print("import_ok=qwenpaw.app.channels + echo_process + lucent_process")
        print(
            "handler=lucent_process when LUCENT_BASE_URL + CHANNEL_SIDECAR_SECRET set"
        )
        return

    parser.print_help()
    raise SystemExit(2)


if __name__ == "__main__":
    main()
