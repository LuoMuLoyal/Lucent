"""Run one read-only statement and hand back its rows.

The scenario has no business rules of its own: the statement rules live in the
domain value object, and reaching the store is the port's job. What happens here
is the translation a caller should not have to think about — parameters inlined,
row ceiling resolved, domain result projected onto the DTO the transport maps.
"""

from __future__ import annotations

from knowledge_hypergraph.application.dto import QueryResultDto, RunQueryInput
from knowledge_hypergraph.application.interfaces.port import IHypergraphPort
from knowledge_hypergraph.application.interfaces.use_case import IUseCase, use_case
from knowledge_hypergraph.domain.constants import DEFAULT_ROW_LIMIT, MAX_ROW_LIMIT
from knowledge_hypergraph.domain.value_objects import QueryStatement


@use_case
class RunQuery(IUseCase[RunQueryInput, QueryResultDto]):
    """Validate, render, execute — in that order, so nothing reaches the store unchecked."""

    port: IHypergraphPort

    async def __call__(self, data: RunQueryInput) -> QueryResultDto:
        """Run the statement and project the domain result onto the DTO."""
        statement = QueryStatement.parse(data.statement)
        rendered = statement.render(data.params)
        result = await self.port.execute(rendered, _resolve_limit(data.limit))
        return QueryResultDto(
            columns=result.columns,
            rows=result.rows,
            truncated=result.truncated,
            elapsed_ms=result.elapsed_ms,
            evidence=result.evidence,
        )


def _resolve_limit(requested: int | None) -> int:
    """A ceiling the caller cannot raise: asking for more only gets ``MAX_ROW_LIMIT``."""
    if requested is None or requested <= 0:
        return DEFAULT_ROW_LIMIT
    return min(requested, MAX_ROW_LIMIT)
