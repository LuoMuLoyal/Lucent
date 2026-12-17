"""CLI entry: lucent-channel."""

from __future__ import annotations

import argparse
import asyncio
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
    parser.add_argument(
        "--check-plugins",
        action="store_true",
        help="CI gate: discover 18 plugins and import each driver entry",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Long-running health server + sidecar-config poll",
    )
    parser.add_argument(
        "--host",
        default="0.0.0.0",
        help="Serve bind host (default 0.0.0.0)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8787,
        help="Serve bind port (default 8787)",
    )
    args = parser.parse_args(argv)

    from lucent_channel.bootstrap import ensure_runtime_dirs, skip_console_builtin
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

    if args.check_plugins:
        from lucent_channel.plugin_gate import run_plugin_gate

        report = run_plugin_gate()
        print(f"discovered={report.discovered} expected={report.expected}")
        for item in report.items:
            print(
                f"  - {item.plugin_id} → {item.entry_module}.{item.entry_qualname}"
            )
        if report.import_errors:
            for err in report.import_errors:
                print(f"FAIL {err}", file=sys.stderr)
            raise SystemExit(1)
        print("plugin_gate_ok")
        return

    if args.serve:
        from lucent_channel.serve import run_serve

        asyncio.run(run_serve(host=args.host, port=args.port))
        return

    if args.echo:
        work = ensure_runtime_dirs()
        skip_console_builtin()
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

        from qwenpaw.app.channels.base import BaseChannel, ProcessHandler
        from lucent_channel.echo import echo_process
        from lucent_channel.process import lucent_process

        # ChannelManager import pulls registry; console builtin already skipped.
        from qwenpaw.app.channels.manager import ChannelManager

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
