"""Composition root: the only place that knows every layer's concrete classes.

Wiring order mirrors the dependency direction: settings → infrastructure adapter →
use cases → servicer → server. Nothing below this package imports it.
"""

from __future__ import annotations

import asyncio
import logging

import grpc

from composition.settings import GrpcSettings

from knowledge_hypergraph.application.use_cases import CheckHealth, RunQuery
from knowledge_hypergraph.infrastructure import TypeDbHypergraph, TypeDbSettings
from knowledge_hypergraph.interfaces.grpc.server import build_server, serve
from knowledge_hypergraph.interfaces.grpc.servicer import KnowledgeHypergraphServicer

logger = logging.getLogger("knowledge_hypergraph")


def build() -> tuple[grpc.aio.Server, TypeDbHypergraph, int]:
    """Assemble the object graph and bind the listener; return what needs closing."""
    store_settings = TypeDbSettings()
    if not store_settings.password:
        # Not fatal: the service still answers Health with "unavailable", which is
        # what an operator needs to see. The first Query reports the same reason.
        logger.warning("HYPERGRAPH_PASSWORD is not set; the store will report unavailable.")
    port_adapter = TypeDbHypergraph(store_settings)
    servicer = KnowledgeHypergraphServicer(
        run_query=RunQuery(port=port_adapter),
        check_health=CheckHealth(port=port_adapter),
    )
    entrypoint = GrpcSettings()
    server, bound_port = build_server(
        servicer=servicer,
        api_token=entrypoint.api_token,
        listen_address=entrypoint.listen_address,
    )
    return server, port_adapter, bound_port


def main() -> int:
    """Entrypoint for ``python -m composition`` and the container's CMD.

    The server is built **inside** the running loop: a ``grpc.aio`` server binds
    its internal futures to the loop that was current when it was created, so
    building it outside ``asyncio.run`` yields "attached to a different loop".
    """
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    return asyncio.run(_serve())


async def _serve() -> int:
    """Build, bind, and run until cancelled — all on one loop."""
    server, port_adapter, bound_port = build()
    logger.info("knowledge_hypergraph listening on port %s", bound_port)
    try:
        await serve(server)
    finally:
        port_adapter.close()
    return 0
