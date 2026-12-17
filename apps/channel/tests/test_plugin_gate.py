"""Plugin discover + driver import CI gate."""

from __future__ import annotations

import unittest

from lucent_channel.plugin_gate import run_plugin_gate


class PluginGateTests(unittest.TestCase):
    def test_plugin_gate_eighteen_drivers_import(self) -> None:
        report = run_plugin_gate(expect=18)
        self.assertEqual(report.discovered, 18)
        self.assertEqual(len(report.items), 18)
        self.assertEqual(report.import_errors, ())


if __name__ == "__main__":
    unittest.main()
