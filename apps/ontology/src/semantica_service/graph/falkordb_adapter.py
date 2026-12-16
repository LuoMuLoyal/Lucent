"""FalkorDB GraphStore adapter for the Semantica sidecar.

Upstream ``FalkorDBStore.execute_query`` returns rows as lists plus a
``header``. The rest of this service expects dict records (see ``/query``),
so this adapter normalises the payload without rewriting the Cypher.
"""

from __future__ import annotations

from typing import Any

from semantica.graph_store.falkordb_store import FalkorDBStore as _ForkFalkorDBStore

FalkorDBStore: Any = _ForkFalkorDBStore


class FalkorDBGraphStore(FalkorDBStore):  # type: ignore[misc]
    """A ``FalkorDBStore`` whose query payload matches Neo4j's dict records."""

    def is_open(self) -> bool:
        return getattr(self, "_client", None) is not None

    def execute_query(
        self,
        query: str,
        parameters: dict[str, Any] | None = None,
        **options: Any,
    ) -> dict[str, Any]:
        raw = super().execute_query(query, parameters, **options)
        if not raw.get("success", True):
            return raw

        header = raw.get("header")
        keys = _header_keys(header)
        records_in = raw.get("records") or []
        records: list[dict[str, Any]] = []
        for row in records_in:
            if isinstance(row, dict):
                records.append({str(k): v for k, v in row.items()})
                continue
            if isinstance(row, (list, tuple)):
                if not keys:
                    keys = [f"col{i}" for i in range(len(row))]
                records.append(
                    {
                        keys[i] if i < len(keys) else f"col{i}": _as_plain(value)
                        for i, value in enumerate(row)
                    }
                )
                continue
            records.append({"value": _as_plain(row)})

        return {
            "success": True,
            "records": records,
            "keys": keys,
            "metadata": raw.get("metadata") or {"query": query},
        }


def _header_keys(header: Any) -> list[str]:
    """Map FalkorDB's header shape onto column names."""
    if not header:
        return []
    keys: list[str] = []
    for i, col in enumerate(header):
        if isinstance(col, (list, tuple)) and len(col) >= 2:
            keys.append(str(col[1]))
        elif isinstance(col, str):
            keys.append(col)
        else:
            name = getattr(col, "name", None)
            keys.append(str(name) if name is not None else f"col{i}")
    return keys


def _as_plain(value: Any) -> Any:
    """Best-effort JSON-safe rendering for FalkorDB cell values."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, dict):
        return {str(k): _as_plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_as_plain(item) for item in value]
    properties = getattr(value, "properties", None)
    if isinstance(properties, dict):
        node = {str(k): _as_plain(v) for k, v in properties.items()}
        labels = getattr(value, "labels", None)
        if labels is not None:
            node["_labels"] = sorted(labels) if not isinstance(labels, str) else [labels]
        rel_type = getattr(value, "relation", None) or getattr(value, "type", None)
        if rel_type is not None and "_labels" not in node:
            node["_type"] = str(rel_type)
        element_id = getattr(value, "id", None) or getattr(value, "element_id", None)
        if element_id is not None:
            node["_element_id"] = str(element_id)
        return node
    return str(value)
