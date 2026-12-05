"""Driving adapters. Only the transport lives here; wiring lives in composition."""

from .grpc.servicer import KnowledgeHypergraphServicer

__all__ = ["KnowledgeHypergraphServicer"]
