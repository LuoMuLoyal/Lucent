"""Input and output of the query scenario."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import field
from typing import Any

from knowledge_hypergraph.application.interfaces.dto import dto


@dto
class RunQueryInput:
    """What a caller asks for: a statement, its values, and an optional row ceiling."""

    statement: str
    params: Mapping[str, str] = field(default_factory=dict)
    limit: int | None = None


@dto
class QueryResultDto:
    """Rows and evidence, in the shape the transport maps onto the wire contract."""

    columns: tuple[str, ...]
    rows: tuple[Mapping[str, Any], ...]
    truncated: bool
    elapsed_ms: int
    evidence: tuple[Mapping[str, Any], ...] = field(default_factory=tuple)
