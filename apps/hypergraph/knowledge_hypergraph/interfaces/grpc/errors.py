"""Refusal → canonical gRPC status, per AIP-193.

The reason strings live here so the Python server and the TypeScript client agree
on them by construction: the client branches on `reason`, the transport branches
on `code`, and neither invents a third vocabulary.
"""

from __future__ import annotations

from google.rpc import code_pb2, error_details_pb2, status_pb2

#: Globally unique domain for this service's ErrorInfo (AIP-193).
ERROR_DOMAIN = "lucent.knowledge-hypergraph"

#: Refusal reason → canonical code. Reasons are UPPER_SNAKE_CASE, unique per domain.
REASON_TO_CODE: dict[str, int] = {
    "SYNTAX_ERROR": code_pb2.INVALID_ARGUMENT,
    "MULTIPLE_STATEMENTS": code_pb2.INVALID_ARGUMENT,
    "NOT_READ_ONLY": code_pb2.PERMISSION_DENIED,
    "UNSUPPORTED_FEATURE": code_pb2.UNIMPLEMENTED,
    "TIMEOUT": code_pb2.DEADLINE_EXCEEDED,
    "STORE_UNAVAILABLE": code_pb2.UNAVAILABLE,
    "INTERNAL": code_pb2.INTERNAL,
}


def status_details(reason: str, message: str, **metadata: str) -> bytes:
    """Serialize a `google.rpc.Status` for `grpc-status-details-bin`."""
    info = error_details_pb2.ErrorInfo(
        reason=reason,
        domain=ERROR_DOMAIN,
        metadata={key: str(value) for key, value in metadata.items()},
    )
    status = status_pb2.Status(
        code=REASON_TO_CODE.get(reason, code_pb2.INTERNAL),
        message=message,
    )
    status.details.add().Pack(info)
    serialized: bytes = status.SerializeToString()
    return serialized
