"""The gRPC surface, exercised over a real channel.

An in-process server on an ephemeral port is used rather than a mocked stub: the
things worth pinning here are the ones mocks cannot show — that ``Health`` is
reachable without a token, that ``Query`` is not, and that a refusal arrives as an
``ErrorKind`` rather than as a status code the caller has to interpret.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import grpc
import pytest
from google.rpc import error_details_pb2, status_pb2

from knowledge_hypergraph.application.exceptions import StatementRejectedError, StoreUnavailableError
from knowledge_hypergraph.application.use_cases import CheckHealth, RunQuery
from knowledge_hypergraph.domain.constants.error_kind import ErrorKind
from knowledge_hypergraph.domain.value_objects import HealthStatus
from knowledge_hypergraph.interfaces.grpc.auth import BearerTokenInterceptor
from knowledge_hypergraph.interfaces.grpc.servicer import KnowledgeHypergraphServicer
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2 as pb
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2_grpc as pb_grpc
from tests.fakes.fake_hypergraph_port import FakeHypergraphPort, rows

pytestmark = pytest.mark.anyio

TOKEN = "test-token"  # noqa: S105 - a test fixture token, not a credential
AUTH = (("authorization", f"Bearer {TOKEN}"),)


@asynccontextmanager
async def served(port: FakeHypergraphPort, *, token: str = TOKEN) -> AsyncIterator[pb_grpc.KnowledgeHypergraphStub]:
    """Start the servicer on an ephemeral port and yield a stub for it."""
    servicer = KnowledgeHypergraphServicer(
        run_query=RunQuery(port=port),
        check_health=CheckHealth(port=port),
    )
    server = grpc.aio.server(interceptors=[BearerTokenInterceptor(token)])
    pb_grpc.add_KnowledgeHypergraphServicer_to_server(servicer, server)
    bound = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    channel = grpc.aio.insecure_channel(f"127.0.0.1:{bound}")
    try:
        yield pb_grpc.KnowledgeHypergraphStub(channel)
    finally:
        await channel.close()
        await server.stop(grace=0)


async def test_health_is_reachable_without_a_token() -> None:
    port = FakeHypergraphPort(
        status=HealthStatus(available=True, database="knowledge_hypergraph", server_version="3.15.0")
    )

    async with served(port) as stub:
        reply = await stub.Health(pb.HealthRequest())

    assert reply.available is True
    assert reply.database == "knowledge_hypergraph"
    assert reply.server_version == "3.15.0"


async def test_query_without_a_token_is_unauthenticated() -> None:
    async with served(FakeHypergraphPort()) as stub:
        with pytest.raises(grpc.aio.AioRpcError) as raised:
            await stub.Query(pb.QueryRequest(typeql="match $x isa drug;"))

    assert raised.value.code() is grpc.StatusCode.UNAUTHENTICATED


async def test_query_with_a_token_returns_rows_and_columns() -> None:
    port = FakeHypergraphPort(result=rows({"name": "Warfarin", "prov": "lucent:edge/1"}))

    async with served(port) as stub:
        reply = await stub.Query(
            pb.QueryRequest(typeql="match $d isa drug, has name $n; $n == ?drug;", params={"drug": "Warfarin"}),
            metadata=AUTH,
        )

    assert list(reply.columns) == ["name", "prov"]
    assert reply.rows[0]["name"] == "Warfarin"
    assert port.executed[0][0].endswith('$n == "Warfarin";')


async def test_a_write_is_refused_with_a_canonical_status_and_reason() -> None:
    """AIP-193: the code is the contract, the reason is the machine-readable detail."""
    port = FakeHypergraphPort()

    async with served(port) as stub:
        with pytest.raises(grpc.aio.AioRpcError) as raised:
            await stub.Query(pb.QueryRequest(typeql="insert $x isa drug;"), metadata=AUTH)

    assert raised.value.code() is grpc.StatusCode.PERMISSION_DENIED
    details = raised.value.trailing_metadata()
    raw = dict(details).get("grpc-status-details-bin")
    assert raw is not None
    decoded = status_pb2.Status.FromString(raw)
    info = error_details_pb2.ErrorInfo()
    decoded.details[0].Unpack(info)
    assert info.reason == "NOT_READ_ONLY"
    assert info.domain == "lucent.knowledge-hypergraph"
    assert port.executed == []


async def test_an_unreachable_store_is_unavailable_not_internal() -> None:
    port = FakeHypergraphPort(error=StoreUnavailableError("driver missing"))

    async with served(port) as stub:
        with pytest.raises(grpc.aio.AioRpcError) as raised:
            await stub.Query(pb.QueryRequest(typeql="match $x isa drug;"), metadata=AUTH)

    assert raised.value.code() is grpc.StatusCode.UNAVAILABLE
    assert "driver missing" in raised.value.details()


async def test_a_statement_the_store_refused_is_invalid_argument_with_a_reason() -> None:
    """A typo in a type label must reach the caller as its own refusal.

    Reporting it as ``UNAVAILABLE`` would read as "the graph is down", and a caller
    that believes that never rewrites a statement that was one word from running.
    """
    port = FakeHypergraphPort(
        error=StatementRejectedError(ErrorKind.SYNTAX, "TypeDB query failed: [INF2] Type label 'nope' not found.")
    )

    async with served(port) as stub:
        with pytest.raises(grpc.aio.AioRpcError) as raised:
            await stub.Query(pb.QueryRequest(typeql="match $x isa drug, has nope $y;"), metadata=AUTH)

    assert raised.value.code() is grpc.StatusCode.INVALID_ARGUMENT
    raw = dict(raised.value.trailing_metadata()).get("grpc-status-details-bin")
    assert raw is not None
    info = error_details_pb2.ErrorInfo()
    status_pb2.Status.FromString(raw).details[0].Unpack(info)
    assert info.reason == "SYNTAX_ERROR"


async def test_a_limit_of_zero_falls_back_to_the_default() -> None:
    port = FakeHypergraphPort()

    async with served(port) as stub:
        await stub.Query(pb.QueryRequest(typeql="match $x isa drug;", limit=0), metadata=AUTH)

    assert port.executed[0][1] == 100
