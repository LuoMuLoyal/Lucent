"""Bearer-token authentication for the gRPC entrypoint.

Health stays open on purpose: a container health check and a load balancer probe
cannot carry a credential. Every other method requires ``authorization: Bearer
<token>`` in the call metadata, checked once per call, before the use case runs.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

import grpc

#: The one method a caller may reach without a token.
_OPEN_METHOD = "/knowledge_hypergraph.v1.KnowledgeHypergraph/Health"

_METADATA_KEY = "authorization"
_BEARER = "Bearer "


def _token_from(metadata: tuple[tuple[str, str], ...]) -> str:
    """Extract the bearer token from call metadata, or ``""``."""
    for key, value in metadata:
        if key.lower() == _METADATA_KEY and value.startswith(_BEARER):
            return value[len(_BEARER) :]
    return ""


class BearerTokenInterceptor(grpc.aio.ServerInterceptor):
    """Reject a call whose metadata does not carry the configured token."""

    def __init__(self, token: str) -> None:
        """Remember the token; an empty token refuses every protected call."""
        self._token = token

    async def intercept_service(
        self,
        continuation: Callable[[grpc.HandlerCallDetails], Awaitable[grpc.RpcMethodHandler | None]],
        handler_call_details: grpc.HandlerCallDetails,
    ) -> grpc.RpcMethodHandler | None:
        """Wrap the handler when the call must be authenticated."""
        handler = await continuation(handler_call_details)
        if handler is None or handler_call_details.method == _OPEN_METHOD:
            return handler
        return _guarded(handler, self._token)


def _guarded(handler: grpc.RpcMethodHandler, token: str) -> grpc.RpcMethodHandler:
    """Return a handler that aborts unless the metadata carries ``token``."""

    async def unary_unary(request: object, context: grpc.aio.ServicerContext[object, object]) -> object:
        if not token or _token_from(tuple(context.invocation_metadata())) != token:
            await context.abort(grpc.StatusCode.UNAUTHENTICATED, "Missing or invalid bearer token.")
        if handler.unary_unary is None:
            raise grpc.RpcError  # unreachable: the service declares unary methods only
        return await handler.unary_unary(request, context)

    return grpc.unary_unary_rpc_method_handler(
        unary_unary,
        request_deserializer=handler.request_deserializer,
        response_serializer=handler.response_serializer,
    )
