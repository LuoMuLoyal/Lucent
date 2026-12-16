"""Amazon Neptune GraphStore adapter for the Semantica sidecar.

Upstream ``AmazonNeptuneStore`` already returns dict records. This thin
subclass adds the pool's ``is_open`` probe.
"""

from __future__ import annotations

from typing import Any

from semantica.graph_store.amazon_neptune import (
    AmazonNeptuneStore as _ForkAmazonNeptuneStore,
)

AmazonNeptuneStore: Any = _ForkAmazonNeptuneStore


class AmazonNeptuneGraphStore(AmazonNeptuneStore):  # type: ignore[misc]
    """An ``AmazonNeptuneStore`` that reports openness for the pool."""

    def is_open(self) -> bool:
        if getattr(self, "_connected", False):
            return True
        return getattr(self, "_driver", None) is not None
