"""Build the GraphStore for the configured Semantica backend."""

from __future__ import annotations

from typing import Any

from ..config import Settings
from .adapter import Neo4jGraphStore
from .age_adapter import ApacheAgeGraphStore
from .backends import GraphStore
from .falkordb_adapter import FalkorDBGraphStore
from .neptune_adapter import AmazonNeptuneGraphStore


def create_graph_store(settings: Settings) -> GraphStore:
    """Construct a connected-ready store for ``settings.graph_backend``.

    The caller (``StorePool``) still invokes ``connect()``; this only picks
    the constructor and connection arguments.
    """
    backend = settings.graph_backend
    if backend == "neo4j":
        return _neo4j(settings)
    if backend == "falkordb":
        return _falkordb(settings)
    if backend == "apache-age":
        return _apache_age(settings)
    if backend == "amazon-neptune":
        return _amazon_neptune(settings)
    raise RuntimeError(f"Unsupported GRAPH_BACKEND={backend!r}")


def _neo4j(settings: Settings) -> GraphStore:
    if not settings.neo4j_password:
        raise RuntimeError(
            "NEO4J_PASSWORD is not set; refusing to connect without credentials."
        )
    store: Any = Neo4jGraphStore(
        uri=settings.neo4j_uri,
        user=settings.neo4j_user,
        password=settings.neo4j_password,
        database=settings.neo4j_database,
        connection_timeout=settings.connect_timeout_s,
        max_connection_pool_size=settings.pool_max_size,
        timeout_ms=settings.statement_timeout_ms,
    )
    return store


def _falkordb(settings: Settings) -> GraphStore:
    store: Any = FalkorDBGraphStore(
        host=settings.falkordb_host,
        port=settings.falkordb_port,
        password=settings.falkordb_password or None,
        graph_name=settings.falkordb_graph_name,
    )
    return store


def _apache_age(settings: Settings) -> GraphStore:
    if not settings.age_connection_string.strip():
        raise RuntimeError(
            "AGE_CONNECTION_STRING is not set; refusing to connect without a DSN."
        )
    store: Any = ApacheAgeGraphStore(
        connection_string=settings.age_connection_string,
        graph_name=settings.age_graph_name,
        timeout_ms=settings.statement_timeout_ms,
    )
    return store


def _amazon_neptune(settings: Settings) -> GraphStore:
    if not settings.neptune_endpoint.strip():
        raise RuntimeError(
            "NEPTUNE_ENDPOINT is not set; refusing to connect without a cluster."
        )
    store: Any = AmazonNeptuneGraphStore(
        endpoint=settings.neptune_endpoint,
        port=settings.neptune_port,
        region=settings.neptune_region,
        iam_auth=settings.neptune_iam_auth,
        access_key=settings.neptune_access_key or None,
        secret_key=settings.neptune_secret_key or None,
        session_token=settings.neptune_session_token or None,
        connection_timeout=float(settings.connect_timeout_s),
        max_connection_pool_size=settings.pool_max_size,
    )
    return store
