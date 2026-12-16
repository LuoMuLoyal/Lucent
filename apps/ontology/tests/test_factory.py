"""GraphStore factory selects official Semantica backends."""

from __future__ import annotations

import pytest

from semantica_service.config import Settings
from semantica_service.graph.adapter import Neo4jGraphStore
from semantica_service.graph.age_adapter import ApacheAgeGraphStore
from semantica_service.graph.factory import create_graph_store
from semantica_service.graph.falkordb_adapter import FalkorDBGraphStore
from semantica_service.graph.neptune_adapter import AmazonNeptuneGraphStore


def test_neo4j_backend_builds_neo4j_store() -> None:
    store = create_graph_store(
        Settings(
            graph_backend="neo4j",
            neo4j_password="secret",
            neo4j_uri="bolt://neo4j:7687",
        )
    )
    assert isinstance(store, Neo4jGraphStore)


def test_falkordb_backend_builds_falkordb_store() -> None:
    store = create_graph_store(
        Settings(
            graph_backend="falkordb",
            falkordb_host="falkordb",
            falkordb_port=6379,
            falkordb_graph_name="lucent",
        )
    )
    assert isinstance(store, FalkorDBGraphStore)


def test_apache_age_requires_dsn() -> None:
    with pytest.raises(RuntimeError, match="AGE_CONNECTION_STRING"):
        create_graph_store(Settings(graph_backend="apache-age", age_connection_string=""))


def test_apache_age_backend_builds_age_store() -> None:
    store = create_graph_store(
        Settings(
            graph_backend="apache-age",
            age_connection_string="host=db dbname=agedb user=postgres password=x",
            age_graph_name="semantica",
        )
    )
    assert isinstance(store, ApacheAgeGraphStore)


def test_neptune_requires_endpoint() -> None:
    with pytest.raises(RuntimeError, match="NEPTUNE_ENDPOINT"):
        create_graph_store(Settings(graph_backend="amazon-neptune", neptune_endpoint=""))


def test_neptune_backend_builds_neptune_store() -> None:
    store = create_graph_store(
        Settings(
            graph_backend="amazon-neptune",
            neptune_endpoint="cluster.region.neptune.amazonaws.com",
            neptune_region="us-east-1",
        )
    )
    assert isinstance(store, AmazonNeptuneGraphStore)


def test_graph_label_follows_backend() -> None:
    assert Settings(graph_backend="neo4j", neo4j_database="neo4j").graph_label == "neo4j"
    assert (
        Settings(graph_backend="falkordb", falkordb_graph_name="g1").graph_label == "g1"
    )
    assert (
        Settings(graph_backend="apache-age", age_graph_name="agedb").graph_label
        == "agedb"
    )
