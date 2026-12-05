"""gRPC entrypoint: servicer, authentication and the server itself."""

from .auth import BearerTokenInterceptor
from .servicer import KnowledgeHypergraphServicer

__all__ = ["BearerTokenInterceptor", "KnowledgeHypergraphServicer"]
