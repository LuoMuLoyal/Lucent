"""Build and run the gRPC server.

The server is the only place that knows the transport library, which is why the
composition root asks this module for an already-configured object.
"""

from __future__ import annotations

import asyncio

import grpc

from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2_grpc as pb_grpc

from .auth import BearerTokenInterceptor
from .servicer import KnowledgeHypergraphServicer


class BindFailedError(RuntimeError):
    """The listener could not be bound (address in use, or not local)."""

    def __init__(self, address: str) -> None:
        """Name the address that failed, so the operator does not have to guess."""
        super().__init__(f"could not bind {address}")


def build_server(
    *,
    servicer: KnowledgeHypergraphServicer,
    api_token: str,
    listen_address: str,
) -> tuple[grpc.aio.Server, int]:
    """Create the server and bind it; return it with the port actually bound."""
    server = grpc.aio.server(interceptors=[BearerTokenInterceptor(api_token)])
    pb_grpc.add_KnowledgeHypergraphServicer_to_server(servicer, server)
    port = server.add_insecure_port(listen_address)
    if port == 0:
        raise BindFailedError(listen_address)
    return server, port


async def serve(server: grpc.aio.Server) -> None:
    """Start the server and keep it running until cancelled."""
    await server.start()
    try:
        await server.wait_for_termination()
    finally:
        await server.stop(grace=1)


async def serve_forever(server: grpc.aio.Server) -> None:
    """Alias kept for the composition root's readability."""
    await serve(server)


def run(server: grpc.aio.Server) -> None:
    """Blocking entrypoint for a synchronous ``main()``."""
    asyncio.run(serve(server))
