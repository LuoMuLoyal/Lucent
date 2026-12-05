"""Where the store is, and how long one query may take.

Every field has a default so the composition root can build the settings with no
arguments; a missing password is caught when the port is used, not at startup,
because a service that cannot reach its store should still answer ``Health`` with
"unavailable" instead of refusing to boot.
"""

from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class TypeDbSettings(BaseSettings):
    """Connection settings for the TypeDB server holding the hypergraph."""

    model_config = SettingsConfigDict(env_prefix="HYPERGRAPH_", env_file=".env", extra="ignore")

    #: ``host:port`` of the server's gRPC endpoint (TypeDB's default is 1729).
    address: str = "localhost:1729"
    #: The database (a TypeDB server hosts several; one graph per database).
    database: str = "knowledge_hypergraph"
    username: str = "admin"
    #: Empty means "not configured": the port reports unavailable rather than guessing.
    password: str = ""
    #: Server-side cancellation bound for one read transaction.
    query_timeout_ms: int = 20_000
    #: Hard ceiling on rows read from the server, independent of what a caller asks for.
    max_rows: int = 1_000
