"""Regenerate the v1 gRPC stubs from the shared contract.

The proto is the source of truth and lives in the monorepo contract layer
(``packages/contracts/proto``), because the NestJS side loads the same file at
runtime. The Python stubs are committed rather than generated during the image
build: they are a build artefact nothing edits by hand, and committing them keeps
the Dockerfile free of protoc.

Run from ``apps/hypergraph``:

    uv run python scripts/generate_proto.py
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent.parent
CONTRACT_ROOT = APP_ROOT.parent.parent / "packages" / "contracts" / "proto"
PROTO = CONTRACT_ROOT / "knowledge_hypergraph" / "v1" / "knowledge_hypergraph.proto"


def main() -> int:
    """Invoke protoc against the shared contract and the local package root."""
    if not PROTO.is_file():
        print(f"contract not found: {PROTO}", file=sys.stderr)
        return 1
    return subprocess.call(  # noqa: S603 - fixed argv, no shell, no user input
        [
            sys.executable,
            "-m",
            "grpc_tools.protoc",
            f"-I{CONTRACT_ROOT}",
            f"--python_out={APP_ROOT}",
            f"--grpc_python_out={APP_ROOT}",
            str(PROTO),
        ],
        check=False,
    )


if __name__ == "__main__":
    raise SystemExit(main())
