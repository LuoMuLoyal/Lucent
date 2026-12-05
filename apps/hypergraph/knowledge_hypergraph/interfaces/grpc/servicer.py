"""The gRPC servicer: transport concerns only.

Failures leave through the gRPC status, not through the message. The refusal is
carried as a `google.rpc.Status` in `grpc-status-details-bin` with one
`ErrorInfo` (reason/domain/metadata), which is what AIP-193 prescribes and what a
standard client already knows how to read. Putting an `ok`/`error` field in the
reply instead would be a second error model layered over gRPC's own.
"""

from __future__ import annotations

from typing import NoReturn

import grpc
from google.rpc import code_pb2

from knowledge_hypergraph.application.dto import HealthDto, HealthInput, QueryResultDto, RunQueryInput
from knowledge_hypergraph.application.exceptions import StatementRejectedError, StoreUnavailableError
from knowledge_hypergraph.application.interfaces.use_case import IUseCase
from knowledge_hypergraph.domain.exceptions import StatementRefusedError
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2 as pb
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2_grpc as pb_grpc

from . import errors, mapping


class _AbortReturnedError(RuntimeError):
    """`abort` is total; reaching this means the library changed under us."""


#: Refusal class → ErrorInfo.reason (UPPER_SNAKE_CASE, unique in this domain).
_REASON_BY_KIND = {
    "syntax_error": "SYNTAX_ERROR",
    "multiple_statements": "MULTIPLE_STATEMENTS",
    "not_read_only": "NOT_READ_ONLY",
    "unsupported_feature": "UNSUPPORTED_FEATURE",
    "timeout": "TIMEOUT",
    "internal": "INTERNAL",
}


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
        """Report reachability as a value: a probe must not become the failure it reports."""
        del request, context
        return mapping.to_health_reply(await self._check_health(HealthInput()))

    async def Query(  # noqa: N802 - the name is the RPC's, fixed by the contract
        self,
        request: pb.QueryRequest,
        context: grpc.aio.ServicerContext[pb.QueryRequest, pb.QueryReply],
    ) -> pb.QueryReply:
        """Run one read-only statement, or abort with the canonical status."""
        try:
            result = await self._run_query(
                RunQueryInput(
                    statement=request.typeql,
                    params=dict(request.params),
                    limit=request.limit or None,
                )
            )
        except StatementRefusedError as refusal:
            reason = _REASON_BY_KIND.get(refusal.kind.value, "INTERNAL")
            await _abort(context, reason, refusal.message)
        except StatementRejectedError as rejection:
            # 存储层拒绝了语句本身（类型名写错、解析失败、事务超时）：这是**调用方
            # 可以改对**的失败，必须说成自己的类别，而不是"库不可用"。
            reason = _REASON_BY_KIND.get(rejection.kind.value, "INTERNAL")
            await _abort(context, reason, rejection.message)
        except StoreUnavailableError as failure:
            await _abort(context, "STORE_UNAVAILABLE", str(failure))
        return mapping.to_query_reply(result)


async def _abort(
    context: grpc.aio.ServicerContext[object, object],
    reason: str,
    message: str,
) -> NoReturn:
    """Abort with the canonical code plus a serialized `google.rpc.Status`.

    `grpc.aio`'s abort is a coroutine and does not return, so the call sites
    `await` it and never fall through to a success reply.
    """
    code = errors.REASON_TO_CODE.get(reason, code_pb2.INTERNAL)
    context.set_trailing_metadata((("grpc-status-details-bin", errors.status_details(reason, message)),))
    await context.abort(_as_status_code(code), message)
    raise _AbortReturnedError  # unreachable; satisfies NoReturn


#: `google.rpc.Code` number → `grpc.StatusCode`. `grpc.StatusCode(int)` is not a
#: constructor (it is an enum), so the mapping is explicit; the numbers are the
#: same ones the canonical code enum uses.
_STATUS_BY_CODE: dict[int, grpc.StatusCode] = {
    code_pb2.INVALID_ARGUMENT: grpc.StatusCode.INVALID_ARGUMENT,
    code_pb2.PERMISSION_DENIED: grpc.StatusCode.PERMISSION_DENIED,
    code_pb2.UNIMPLEMENTED: grpc.StatusCode.UNIMPLEMENTED,
    code_pb2.DEADLINE_EXCEEDED: grpc.StatusCode.DEADLINE_EXCEEDED,
    code_pb2.UNAVAILABLE: grpc.StatusCode.UNAVAILABLE,
    code_pb2.INTERNAL: grpc.StatusCode.INTERNAL,
}


def _as_status_code(code: int) -> grpc.StatusCode:
    """Translate a canonical code number to the library's enum member."""
    return _STATUS_BY_CODE.get(code, grpc.StatusCode.INTERNAL)
