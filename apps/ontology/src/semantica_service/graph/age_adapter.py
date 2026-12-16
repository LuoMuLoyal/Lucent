"""Apache AGE GraphStore adapter for the Semantica sidecar.

Upstream ``ApacheAgeStore`` already returns dict records matching the Neo4j
payload shape. This thin subclass adds the pool's ``is_open`` probe and applies
``statement_timeout`` on the live Postgres connection (the AGE path has no
Neo4j-style transaction timeout).
"""

from __future__ import annotations

from typing import Any

from semantica.graph_store.age_store import ApacheAgeStore as _ForkApacheAgeStore

ApacheAgeStore: Any = _ForkApacheAgeStore


class ApacheAgeGraphStore(ApacheAgeStore):  # type: ignore[misc]
    """An ``ApacheAgeStore`` that bounds statements and reports openness."""

    def __init__(
        self,
        *,
        timeout_ms: int = 15_000,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._timeout_ms = timeout_ms

    def is_open(self) -> bool:
        return getattr(self, "_conn", None) is not None

    def connect(self, **options: Any) -> bool:
        ok = bool(super().connect(**options))
        if ok and self._timeout_ms > 0 and self._conn is not None:
            with self._conn.cursor() as cur:
                # Postgres statement_timeout is the AGE equivalent of Neo4j's
                # begin_transaction(timeout=...): a runaway Cypher cannot hold
                # the connection indefinitely.
                cur.execute(f"SET statement_timeout = {int(self._timeout_ms)}")
            self._conn.commit()
        return ok
