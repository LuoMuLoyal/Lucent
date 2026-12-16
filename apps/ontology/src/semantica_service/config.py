"""Service configuration.

All settings come from the environment so the same image can run against any
supported Semantica GraphStore backend. Defaults target the local Neo4j
development stack; nothing here carries a credential.
"""

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

GraphBackend = Literal["neo4j", "falkordb", "apache-age", "amazon-neptune"]


class Settings(BaseSettings):
    """Runtime settings for the Semantica service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Graph backend --------------------------------------------------
    # Official Semantica GraphStore backends (upstream extras graph-neo4j /
    # graph-falkordb / graph-apache-age / graph-amazon-neptune). Default stays
    # Neo4j for existing compose profiles; operators switch with GRAPH_BACKEND.
    graph_backend: GraphBackend = Field(
        default="neo4j",
        description="Semantica GraphStore backend: neo4j|falkordb|apache-age|amazon-neptune.",
    )

    # --- Neo4j ----------------------------------------------------------
    # Bolt rather than the HTTP interface: the driver speaks it natively and
    # unlike Apache AGE, Neo4j is its own server, so there is no database to
    # share with the Prisma schema and no search_path to override. Port 7687
    # is Bolt; 7474 is the browser UI and is not used by this service.
    neo4j_uri: str = Field(
        default="bolt://127.0.0.1:7687",
        description="Bolt URI of the Neo4j server.",
    )
    neo4j_user: str = Field(default="neo4j", description="Neo4j user.")
    neo4j_password: str = Field(
        default="",
        description="Neo4j password. Empty means 'not configured', which fails loudly.",
    )
    neo4j_database: str = Field(
        default="neo4j",
        description="Neo4j database to query.",
    )

    # --- FalkorDB -------------------------------------------------------
    # Redis/Valkey protocol; Semantica official lightweight LPG backend.
    falkordb_host: str = Field(default="127.0.0.1", description="FalkorDB host.")
    falkordb_port: int = Field(default=6379, ge=1, description="FalkorDB port.")
    falkordb_password: str = Field(
        default="",
        description="FalkorDB/Redis password. Empty means no AUTH.",
    )
    falkordb_graph_name: str = Field(
        default="semantica",
        description="FalkorDB graph name selected after connect.",
    )

    # --- Apache AGE -----------------------------------------------------
    # BYO PostgreSQL + AGE. Lucent no longer ships AGE as the default graph
    # (ADR-0022), but Semantica still supports it and operators may bring one.
    age_connection_string: str = Field(
        default="",
        description="libpq DSN for Postgres hosting Apache AGE.",
    )
    age_graph_name: str = Field(
        default="semantica",
        description="AGE graph name passed to cypher().",
    )

    # --- Amazon Neptune -------------------------------------------------
    # BYO AWS cluster; Semantica official Bolt OpenCypher path.
    neptune_endpoint: str = Field(
        default="",
        description="Neptune cluster endpoint hostname.",
    )
    neptune_port: int = Field(default=8182, ge=1, description="Neptune Bolt port.")
    neptune_region: str = Field(default="us-east-1", description="AWS region.")
    neptune_iam_auth: bool = Field(
        default=True,
        description="Use IAM SigV4 auth for Neptune Bolt.",
    )
    neptune_access_key: str = Field(default="", description="Optional AWS access key.")
    neptune_secret_key: str = Field(default="", description="Optional AWS secret key.")
    neptune_session_token: str = Field(
        default="",
        description="Optional AWS session token.",
    )

    @property
    def graph_label(self) -> str:
        """Name reported on /health as ``graph`` (backend-specific)."""
        if self.graph_backend == "neo4j":
            return self.neo4j_database
        if self.graph_backend == "falkordb":
            return self.falkordb_graph_name
        if self.graph_backend == "apache-age":
            return self.age_graph_name
        if self.graph_backend == "amazon-neptune":
            return self.neptune_endpoint or "neptune"
        return self.graph_backend

    # --- Connection pool ------------------------------------------------
    # A single shared store serialises concurrent requests (measured 2.9x
    # slower at 16 concurrent callers), so requests borrow from a pool.
    #
    # Neo4j's driver carries its own pool, but sessions are *not* thread-safe,
    # so the service still hands each request its own session; these bounds
    # size that pool and must match the driver's own connection ceiling.
    pool_min_size: int = Field(default=1, ge=1)
    pool_max_size: int = Field(default=10, ge=1)

    # --- Provenance -----------------------------------------------------
    # The audit trail lives in Postgres rather than a file so it survives with
    # the data it describes, and in Lucent's database rather than the graph's:
    # the graph exists only to hold the graph, and audit rows are not graph
    # data. Together with Lucent's own `audit_logs`, one SQL connection can
    # read both. This store is independent of the graph backend, so the
    # AGE -> Neo4j migration does not touch it.
    provenance_dsn: str = Field(
        default=("host=127.0.0.1 port=5432 dbname=lucent user=postgres password=postgres"),
        description="libpq connection string for the provenance store.",
    )
    provenance_table: str = Field(
        default="semantica_provenance",
        description="Table holding the hash-chained provenance entries.",
    )
    # Read-only, and used by the import and verification scripts only: the
    # service never reads the DrugBank source tables at request time.
    source_dsn: str = Field(
        default=("host=127.0.0.1 port=5432 dbname=lucent user=postgres password=postgres"),
        description="libpq connection string for Lucent's DrugBank source tables.",
    )

    # --- Query safety ---------------------------------------------------
    # A runaway variable-length path once ran for two minutes and had to be
    # killed with pg_terminate_backend. Every transaction sets a ceiling.
    #
    # Neo4j has no per-connection statement_timeout, so this is applied per
    # transaction instead (`session.run(..., timeout=...)`), which is stricter:
    # the bound travels with the call rather than with the connection.
    statement_timeout_ms: int = Field(default=15_000, ge=0)
    connect_timeout_s: int = Field(default=10, ge=1)

    # --- Reasoning ------------------------------------------------------
    # A rule's join and SHACL validation both run against the database now, so
    # the work is bounded by the scope rather than by a local fixpoint. The cap
    # stays because a rule over `scope_all` can still return every pair in the
    # graph, and an unbounded response is an unbounded response whatever
    # produces it.
    max_reasoning_facts: int = Field(default=50_000, ge=1)
    reasoning_timeout_s: int = Field(default=30, ge=1)

    # --- Observability --------------------------------------------------
    # JSON by default: the service's useful output is quantitative (how many
    # edges a scope loaded, whether it was truncated, how many facts the
    # fixpoint produced), and those values are only queryable as fields.
    # `text` renders the same fields for a human reading a terminal.
    log_level: str = Field(default="INFO", description="Root log level.")
    log_format: str = Field(
        default="json",
        description="'json' for one object per line, 'text' for a readable line.",
    )

    # --- Authentication -------------------------------------------------
    # Shared bearer token, checked on every route except ``/health``.
    #
    # This service was written to be reachable only over a compose network
    # (``expose``, no published port, no Traefik) and carried no credential at
    # all. It is now published to a host port and called across machines, so
    # that premise is gone: ``/query`` executes read-only Cypher and would
    # otherwise be open to anyone who can reach the port.
    #
    # Empty means "not configured". ``create_app()`` refuses to start rather
    # than serving unprotected — the same posture as an empty
    # ``neo4j_password``, but enforced earlier, because a service that boots
    # without its credential is a service that is already exposed.
    #
    # ``/health`` stays open on purpose: it is the compose healthcheck and
    # whatever a load balancer probes, and neither can carry a credential.
    api_token: str = Field(
        default="",
        description="Shared bearer token; empty refuses startup. Not used by /health.",
    )


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings singleton."""
    return Settings()
