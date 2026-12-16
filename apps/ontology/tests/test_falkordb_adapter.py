"""FalkorDB record normalisation for the /query dict contract."""

from __future__ import annotations

from typing import Any

import pytest

from semantica_service.graph import falkordb_adapter as adapter_module
from semantica_service.graph.falkordb_adapter import FalkorDBGraphStore, _header_keys


def test_header_keys_from_tuple_columns() -> None:
    assert _header_keys([[1, "name"], [1, "count"]]) == ["name", "count"]


def test_header_keys_from_strings() -> None:
    assert _header_keys(["a", "b"]) == ["a", "b"]


def test_list_rows_become_dicts(monkeypatch: pytest.MonkeyPatch) -> None:
    store = object.__new__(FalkorDBGraphStore)

    def parent_execute(
        _self: Any,
        query: str,
        parameters: dict[str, Any] | None = None,
        **options: Any,
    ) -> dict[str, Any]:
        return {
            "success": True,
            "header": [[1, "drug"], [1, "n"]],
            "records": [["Warfarin", 1], ["Aspirin", 2]],
            "metadata": {"query": query},
        }

    monkeypatch.setattr(
        adapter_module.FalkorDBStore,
        "execute_query",
        parent_execute,
    )
    result = FalkorDBGraphStore.execute_query(
        store, "MATCH (n) RETURN n.name AS drug, count(*) AS n"
    )
    assert result["records"] == [
        {"drug": "Warfarin", "n": 1},
        {"drug": "Aspirin", "n": 2},
    ]
    assert result["keys"] == ["drug", "n"]
