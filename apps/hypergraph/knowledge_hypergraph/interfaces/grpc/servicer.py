"""The gRPC servicer: transport concerns only.

Status codes, metadata and the error envelope are decided here; what a statement
means was decided in the domain, and how to reach the store in infrastructure.
"""

from __future__ import annotations

import grpc

from knowledge_hypergraph.application.dto import HealthDto, HealthInput, QueryResultDto, RunQueryInput
from knowledge_hypergraph.application.exceptions import StoreUnavailableError
from knowledge_hypergraph.application.interfaces.use_case import IUseCase
from knowledge_hypergraph.domain.constants import ErrorKind
from knowledge_hypergraph.domain.exceptions import StatementRefusedError
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2 as pb
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2_grpc as pb_grpc

from . import mapping


class KnowledgeHypergraphServicer(pb_grpc.KnowledgeHypergraphServicer):
    """One method per scenario; the use cases are injected as their protocols."""

    def __init__(
        self,
        run_query: IUseCase[RunQueryInput, QueryResultDto],
        check_health: IUseCase[HealthInput, HealthDto],
    ) -> None:
        """Hold the use cases; nothing is constructed here."""
        self._run_query = run_query
        self._check_health = check_health

    async def Health(  # noqa: N802 - the name is the RPC's, fixed by the contract
        self,
        request: pb.HealthRequest,
        context: grpc.aio.ServicerContext[pb.HealthRequest, pb.HealthReply],
    ) -> pb.HealthReply:
        """Report whether the store answers. Never raises for an unreachable store."""
        del request, context
        return mapping.to_health_reply(await self._check_health(HealthInput()))

    async def Query(  # noqa: N802 - the name is the RPC's, fixed by the contract
        self,
        request: pb.QueryRequest,
        context: grpc.aio.ServicerContext[pb.QueryRequest, pb.QueryReply],
    ) -> pb.QueryReply:
        """Run one read-only statement, or answer with the refusal class."""
        del context
        try:
            result = await self._run_query(
                RunQueryInput(
                    statement=request.typeql,
                    params=dict(request.params),
                    limit=request.limit or None,
                )
            )
        except StatementRefusedError as refusal:
            return mapping.error_reply(refusal.kind, refusal.message)
        except StoreUnavailableError as failure:
            return mapping.error_reply(ErrorKind.INTERNAL, str(failure))
        return mapping.to_query_reply(result)
