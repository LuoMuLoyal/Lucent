"""confirmation_required / runner-offline text mapping."""

from __future__ import annotations

import unittest


class ConfirmationCopyTests(unittest.TestCase):
    def test_markers_detectable(self) -> None:
        # Keep in sync with lucent_channel.process post-processing.
        samples = (
            "confirmation_required: approve tool",
            "需要确认后继续执行",
            "runner offline — unavailable",
        )
        for sample in samples:
            lowered = sample.lower()
            hit = (
                "confirmation_required" in lowered
                or "需要确认" in sample
                or (
                    "runner" in lowered
                    and (
                        "offline" in lowered
                        or "unavailable" in lowered
                        or "不可用" in sample
                    )
                )
            )
            self.assertTrue(hit, sample)


if __name__ == "__main__":
    unittest.main()
