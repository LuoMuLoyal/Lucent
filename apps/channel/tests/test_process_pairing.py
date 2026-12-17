"""Unit tests for pairing code extraction (no network)."""

from __future__ import annotations

import unittest

from lucent_channel.process import extract_pairing_code, extract_text


class PairingTests(unittest.TestCase):
    def test_extract_pairing_code_variants(self) -> None:
        self.assertEqual(extract_pairing_code("pair abcd1234"), "abcd1234")
        self.assertEqual(extract_pairing_code("配对 abcd1234"), "abcd1234")
        self.assertEqual(extract_pairing_code("绑定：abcd1234"), "abcd1234")
        self.assertEqual(extract_pairing_code("ABCD1234"), "abcd1234")
        self.assertIsNone(extract_pairing_code("hello"))

    def test_extract_text_from_dict_parts(self) -> None:
        text = extract_text(
            {"content_parts": [{"text": "hi"}, {"text": "there"}]}
        )
        self.assertEqual(text, "hi there")


if __name__ == "__main__":
    unittest.main()
