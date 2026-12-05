"""A stand-in for the TypeDB port.

Tests in ``tests/domain`` and ``tests/application`` do not use mocks: a fake
implements the port and answers from a script, so a use case is exercised through
the same shape it sees in production.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from knowledge_hypergraph.application.exceptions import StoreUnavailableError
from knowledge_hypergraph.application.interfaces.port import IHypergraphPort
from knowledge_hypergraph.domain.value_objects import HealthStatus, QueryResult


class FakeHypergraphPort(IHypergraphPort):
    """Answers with a fixed result, records what it was asked, or raises."""

    def __init__(
        self,
        *,
        result: QueryResult | None = None,
        status: HealthStatus | None = None,
        error: Exception | None = None,
    ) -> None:
        self._result = result or QueryResult(columns=(), rows=(), truncated=False, elapsed_ms=1)
        self._status = status or HealthStatus(available=True, database="hypergraph", server_version="3.15.0")
        self._error = error
        self.executed: list[tuple[str, int]] = []

    async def probe(self) -> HealthStatus:
        if self._error is not None:
            raise self._error
        return self._status

    async def execute(self, statement: str, limit: int) -> QueryResult:
        self.executed.append((statement, limit))
        if self._error is not None:
            raise self._error
        return self._result


def rows(*values: Mapping[str, Any]) -> QueryResult:
    """A result carrying ``values`` as its rows, with the columns of the first."""
    return QueryResult(
        columns=tuple(values[0]) if values else (),
        rows=tuple(values),
        truncated=False,
        elapsed_ms=7,
    )


__all__ = ["FakeHypergraphPort", "StoreUnavailableError", "rows"]
