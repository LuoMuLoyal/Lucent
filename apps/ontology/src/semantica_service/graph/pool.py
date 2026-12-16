"""GraphStore session pooling.

``Neo4jStore`` (semantica's fork adapter) holds a single Neo4j driver and hands
out a *session* per call. Two facts shape this module for Neo4j:

* A Neo4j **session is not thread-safe**, and this service runs its handlers in
  FastAPI's thread pool. A process-wide singleton session would therefore be
  shared across threads — so callers borrow a store per request instead.
* The driver already carries a connection pool and is thread-safe. What this
  module bounds is the number of concurrent *sessions*, which is what the
  service's ``pool_max_size`` has always meant.

The same borrow/release shape applies to FalkorDB, Apache AGE, and Amazon
Neptune: each backend's store object is not assumed thread-safe across
concurrent requests, so the pool still hands one store per request. Backend
selection lives in ``factory.create_graph_store``; this module only pools.

The ``statement_timeout`` equivalent changed shape with the backend. Postgres
(AGE) bounds work per **connection** through a server GUC applied at connect.
Neo4j has no per-connection equivalent: ``db.transaction.timeout`` is
server-wide, and the per-call bound is ``session.begin_transaction(timeout=...)``
inside ``Neo4jGraphStore``. FalkorDB and Neptune rely on client/network
timeouts where the store does not expose an equivalent GUC.
"""

from __future__ import annotations

import threading
from collections import deque
from collections.abc import Iterator
from contextlib import contextmanager

from ..config import Settings, get_settings
from .backends import GraphStore
from .factory import create_graph_store


class StorePool:
    """A bounded pool of connected GraphStore instances.

    Stores are created lazily up to ``pool_max_size`` and returned to the pool
    on release. A store whose connection has been closed is discarded rather
    than handed back out.

    Example:
        >>> pool = StorePool()
        >>> with pool.borrow() as store:
        ...     store.get_stats()
    """

    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings or get_settings()
        self._idle: deque[GraphStore] = deque()
        self._lock = threading.Lock()
        self._created = 0
        self._closed = False

    # ------------------------------------------------------------------
    # Pool mechanics
    # ------------------------------------------------------------------

    def _new_store(self) -> GraphStore:
        """Build and connect a store with this service's connection policy."""
        store = create_graph_store(self._settings)
        store.connect()
        return store

    def _acquire(self) -> GraphStore:
        """Take an idle store, or create one while under the cap."""
        with self._lock:
            if self._closed:
                raise RuntimeError("StorePool is closed")

            while self._idle:
                store = self._idle.pop()
                if _is_usable(store):
                    return store
                # Dead connection: drop it and count it as released instead of
                # returning it to a caller that would fail on first use.
                self._created -= 1

            if self._created < self._settings.pool_max_size:
                self._created += 1
                try:
                    return self._new_store()
                except Exception:
                    self._created -= 1
                    raise

        # Pool is saturated. Failing fast is better than stacking a second wait
        # on top of a backend driver's own connection queue.
        raise TimeoutError(
            f"No graph store available (pool_max_size="
            f"{self._settings.pool_max_size}, backend="
            f"{self._settings.graph_backend}). All stores are in use."
        )

    def _release(self, store: GraphStore) -> None:
        """Return a store to the pool, or discard it when unusable."""
        unusable = not _is_usable(store)
        with self._lock:
            if self._closed or unusable:
                self._created -= 1
                if not unusable:
                    try:
                        store.close()
                    except Exception:  # pragma: no cover - best effort
                        pass
                return
            self._idle.append(store)

    @contextmanager
    def borrow(self) -> Iterator[GraphStore]:
        """Borrow a store for the duration of a ``with`` block.

        The store is always returned to the pool, including when the body
        raises. A pooled store is left usable after an error: adapters open a
        fresh session/cursor per query where the backend requires it.
        """
        store = self._acquire()
        try:
            yield store
        finally:
            self._release(store)

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    @property
    def idle_count(self) -> int:
        """Number of connected stores currently idle."""
        with self._lock:
            return len(self._idle)

    @property
    def size(self) -> int:
        """Number of stores currently created (idle plus borrowed)."""
        with self._lock:
            return self._created

    def close(self) -> None:
        """Close every idle store. Safe to call more than once."""
        with self._lock:
            self._closed = True
            while self._idle:
                store = self._idle.pop()
                self._created -= 1
                try:
                    store.close()
                except Exception:  # pragma: no cover - best effort
                    pass


def _is_usable(store: GraphStore) -> bool:
    """Whether a store still holds a live backend connection."""
    return store.is_open()
