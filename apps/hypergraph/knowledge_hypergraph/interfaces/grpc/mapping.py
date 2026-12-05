"""Mapping between use-case DTOs and the gRPC contract.

The wire shapes live in ``knowledge_hypergraph.v1``; the DTOs live in the
application layer. Keeping the translation here is what stops a proto change from
reaching the use cases.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from google.protobuf import struct_pb2

from knowledge_hypergraph.application.dto import HealthDto, QueryResultDto
from knowledge_hypergraph.domain.constants import ErrorKind
from knowledge_hypergraph.v1 import knowledge_hypergraph_pb2 as pb


def _struct(values: Mapping[str, Any]) -> struct_pb2.Struct:
    """Build a protobuf Struct, which is how an open-ended row is carried."""
    struct = struct_pb2.Struct()
    struct.update({str(key): value for key, value in values.items()})
    return struct


def to_health_reply(dto: HealthDto) -> pb.HealthReply:
    """Project the health DTO onto its wire shape."""
    return pb.HealthReply(
        available=dto.available,
        database=dto.database,
        server_version=dto.server_version,
        error=dto.error,
    )


def to_query_reply(dto: QueryResultDto) -> pb.QueryReply:
    """Project the query DTO onto its wire shape, rows included."""
    return pb.QueryReply(
        columns=list(dto.columns),
        rows=[_struct(row) for row in dto.rows],
        truncated=dto.truncated,
        elapsed_ms=dto.elapsed_ms,
        evidence=[_struct(item) for item in dto.evidence],
    )


def error_reply(kind: ErrorKind, message: str) -> pb.QueryReply:
    """A refusal, in the shape the caller retries on."""
    return pb.QueryReply(error=pb.QueryError(kind=_error_kind(kind), message=message))


def _error_kind(kind: ErrorKind) -> pb.ErrorKind:
    """Translate the domain's refusal class to the enum on the wire."""
    return {
        ErrorKind.NOT_READ_ONLY: pb.ERROR_KIND_NOT_READ_ONLY,
        ErrorKind.MULTIPLE_STATEMENTS: pb.ERROR_KIND_MULTIPLE_STATEMENTS,
        ErrorKind.SYNTAX: pb.ERROR_KIND_SYNTAX,
        ErrorKind.UNSUPPORTED_FEATURE: pb.ERROR_KIND_UNSUPPORTED_FEATURE,
        ErrorKind.TIMEOUT: pb.ERROR_KIND_TIMEOUT,
        ErrorKind.INTERNAL: pb.ERROR_KIND_INTERNAL,
    }[kind]
