"""CLI entry: lucent-channel."""

from __future__ import annotations

import argparse
import sys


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
        print(f"plugins_root={root}")
        print(f"plugin_count={len(ids)}")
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
