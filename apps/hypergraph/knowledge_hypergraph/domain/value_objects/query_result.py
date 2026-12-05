"""What one executed statement produced.

Rows keep the shape the projection gave them: a hypergraph query is open-ended
about its columns, so pinning a schema here would only be wrong later. ``evidence``
is separate because a citable assertion is not a column a caller has to remember
to project.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True, slots=True)
class QueryResult:
    """The rows a read-only statement returned, plus the evidence beside them."""

    columns: tuple[str, ...]
    rows: tuple[Mapping[str, Any], ...]
    truncated: bool
    elapsed_ms: int
    evidence: tuple[Mapping[str, Any], ...] = field(default_factory=tuple)
