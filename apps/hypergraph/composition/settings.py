"""Settings of the entrypoint itself: where it listens and who may call it."""

from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class GrpcSettings(BaseSettings):
    """Entrypoint settings, separate from the store's."""

    model_config = SettingsConfigDict(env_prefix="HYPERGRAPH_", env_file=".env", extra="ignore")

    #: ``host:port`` for the gRPC listener; the service port is 1730, not TypeDB's 1729.
    listen_address: str = "0.0.0.0:1730"
    #: Shared bearer token. Empty refuses every protected call rather than serving openly.
    api_token: str = ""
