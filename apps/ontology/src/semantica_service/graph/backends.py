"""Official Semantica GraphStore backends Lucent exposes.

Semantica's upstream GraphStore facade supports Neo4j, FalkorDB, Apache AGE,
and Amazon Neptune. This service used to hard-wire Neo4j only; the factory in
``factory`` selects among these official backends so self-host operators are
not capability-crippled relative to upstream.
"""

from __future__ import annotations

from typing import Any, Literal, Protocol

GraphBackendName = Literal["neo4j", "falkordb", "apache-age", "amazon-neptune"]

GRAPH_BACKENDS: tuple[GraphBackendName, ...] = (
    "neo4j",
    "falkordb",
    "apache-age",
    "amazon-neptune",
)


class GraphStore(Protocol):
    """The four methods the service pool and routes call on every backend."""

    def connect(self) -> bool: ...

    def close(self) -> None: ...

    def get_stats(self) -> dict[str, Any]: ...

    def execute_query(
        self,
        query: str,
        parameters: dict[str, Any] | None = None,
        **options: Any,
    ) -> dict[str, Any]: ...

    def is_open(self) -> bool: ...
