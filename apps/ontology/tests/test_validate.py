"""POST /validate with an ontology: the derived shapes actually constrain.

``/validate`` accepts either inline SHACL or an ontology to derive shapes from.
The ontology path runs through semantica's ``SHACLGenerator``, so what a
datatype range turns into matters here rather than being the library's private
business.

The case pinned below is the reason the sidecar moved to semantica 0.8.0:
``_resolve_xsd`` used to prefix *every* range it could not find in its alias
table, so a property declared ``range: "xsd:string"`` produced
``sh:datatype xsd:xsd:string`` — an IRI that resolves to nothing. The shapes
then parsed but the constraint could never be met, so correct data was reported
as non-conforming: a false negative, which for validation means a working graph
looks broken.

No database is involved: the pool answers with a stub and the graph export is
replaced by a fixed Turtle document.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from functools import partial
from typing import Any

import pytest
from conftest import TEST_API_TOKEN
from fastapi.testclient import TestClient

from semantica_service import main
from semantica_service.config import Settings
from semantica_service.routes import validate as validate_route

GRAPH_DATA = """
@prefix lucent: <http://lucent.local/graph#> .

lucent:DB00682 a lucent:Drug ;
    lucent:name "Warfarin" .
"""

INVALID_DATA = """
@prefix lucent: <http://lucent.local/graph#> .

lucent:DB00682 a lucent:Drug ;
    lucent:name 42 .
"""

ONTOLOGY: dict[str, Any] = {
    "namespace": {"base_uri": "http://lucent.local/graph#"},
    "classes": [{"name": "Drug"}],
    "properties": [
        {"name": "name", "type": "datatype", "range": "xsd:string", "domain": "Drug"},
    ],
}


class StubExport:
    """A graph export that answers from a fixed Turtle document."""

    def __init__(self, _store: Any, limit: int, *, turtle: str = GRAPH_DATA) -> None:
        self.node_count = 1
        # Recorded rather than dropped: the route passes its own limit through,
        # and a stub that swallowed it would hide a wiring mistake.
        self.limit = limit
        self._turtle = turtle

    def to_turtle(self) -> str:
        return self._turtle


class StubStore:
    def execute_query(self, query: str, parameters: Any = None) -> dict[str, Any]:
        return {"success": True, "records": [], "keys": []}

    def close(self) -> None:
        pass


class StubPool:
    """The pool the routes borrow from; the export below ignores what it yields."""

    def __init__(self, store: StubStore) -> None:
        self._store = store

    @contextmanager
    def borrow(self) -> Iterator[StubStore]:
        yield self._store

    @property
    def size(self) -> int:
        return 1

    @property
    def idle_count(self) -> int:
        return 0

    def close(self) -> None:
        pass


@pytest.fixture
def settings() -> Settings:
    return Settings(neo4j_database="neo4j", api_token=TEST_API_TOKEN)


def build_client(
    monkeypatch: pytest.MonkeyPatch, settings: Settings, turtle: str = GRAPH_DATA
) -> TestClient:
    """An authenticated client with the graph export replaced by fixed Turtle."""
    monkeypatch.setattr(main, "StorePool", lambda _settings: StubPool(StubStore()))
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    monkeypatch.setattr(validate_route, "GraphExport", partial(StubExport, turtle=turtle))
    return TestClient(main.create_app(), headers={"Authorization": f"Bearer {TEST_API_TOKEN}"})


def test_ontology_datatype_range_does_not_break_conformance(
    monkeypatch: pytest.MonkeyPatch, settings: Settings
) -> None:
    """``range: "xsd:string"`` must constrain to xsd:string, not to nothing."""
    with build_client(monkeypatch, settings) as client:
        response = client.post("/validate", json={"ontology": ONTOLOGY})

    assert response.status_code == 200
    body = response.json()
    assert body["conforms"] is True
    assert body["violation_count"] == 0
    assert body["shacl_source"] == "ontology"


def test_a_real_violation_is_still_reported(
    monkeypatch: pytest.MonkeyPatch, settings: Settings
) -> None:
    """The conformance above must not come from a shape that matches nothing."""
    with build_client(monkeypatch, settings, INVALID_DATA) as client:
        response = client.post("/validate", json={"ontology": ONTOLOGY})

    assert response.status_code == 200
    body = response.json()
    assert body["conforms"] is False
    assert body["violation_count"] >= 1
