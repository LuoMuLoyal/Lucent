"""The bulk provenance writer: the chain it builds must be the library's chain.

``add_edge_provenance.py`` writes 210k entries in one pass instead of one
``ProvenanceManager.track_entity`` round trip per row, so it re-does the
arithmetic the manager does: sequence number, previous checksum, checksum.
Anything the manager records on a row that this path forgets is a row that
``verify_chain`` has to infer rather than read.

That is exactly what happened with ``checksum_version`` in semantica 0.8.0: the
digest changed to a length-prefixed encoding, the manager stamps which encoding
it used on each row, and the bulk path — computing checksums itself — stamped
nothing. Verification still worked (it falls back to "try v2, then v1"), which
is why nothing would have caught it.

No database is involved: ``build_entries`` is pure and is called directly.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

import pytest
from semantica.provenance.integrity import CHECKSUM_VERSION

# The script lives in scripts/, which is not an importable package.
_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "add_edge_provenance.py"
_spec = importlib.util.spec_from_file_location("add_edge_provenance", _SCRIPT)
assert _spec is not None and _spec.loader is not None
add_edge_provenance = importlib.util.module_from_spec(_spec)
sys.modules["add_edge_provenance"] = add_edge_provenance
_spec.loader.exec_module(add_edge_provenance)


def meta() -> Any:
    return add_edge_provenance.ImportMeta(
        source_key="drugbank",
        source_name="DrugBank",
        source_file_name="full database.xml",
        source_exported_at="2026-03-05T00:00:00+00:00",
        imported_row_count=100,
        import_row_id="1",
    )


def rows(count: int = 3) -> list[Any]:
    return [
        add_edge_provenance.ProvRow(
            entity_id=f"lucent:edge/{index}",
            entity_type="graph_assertion",
            source_document="lucent.drugbank_drugs.drug_interactions",
            source_location=f"drugbank_id=DB0000{index}",
            source_quote="The risk or severity of bleeding can be increased.",
            activity_id="lucent:ingest/drugbank_xml@2026-03-05",
        )
        for index in range(count)
    ]


def test_entries_are_stamped_with_the_checksum_version() -> None:
    """Without the stamp a row carries a v2 digest that claims no version."""
    entries = add_edge_provenance.build_entries(rows(), meta(), (0, None))

    assert [entry.checksum_version for entry in entries] == [CHECKSUM_VERSION] * 3


def test_the_chain_links_and_sequences_from_the_stored_head() -> None:
    entries = add_edge_provenance.build_entries(rows(), meta(), (41, "checksum-41"))

    assert [entry.sequence_id for entry in entries] == [42, 43, 44]
    assert entries[0].previous_checksum == "checksum-41"
    assert entries[1].previous_checksum == entries[0].checksum
    assert entries[2].previous_checksum == entries[1].checksum


def test_a_bulk_written_chain_verifies() -> None:
    """The point of stamping: what this path writes passes the library's check.

    An in-memory store is enough — ``verify_chain`` reads entries back and
    re-derives every checksum and link.
    """
    from semantica.provenance import ProvenanceManager

    manager = ProvenanceManager()
    for entry in add_edge_provenance.build_entries(rows(), meta(), (0, None)):
        manager.storage.store(entry)

    report = manager.verify_chain(expected_count=3)

    assert report["valid"] is True
    assert report["total_entries"] == 3
    assert report["count_matches"] is True
    assert report["unsequenced_records"] == 0


def test_stamping_survives_the_payload_round_trip() -> None:
    """The version travels in the entry payload, not in a side channel."""
    entry = add_edge_provenance.build_entries(rows(1), meta(), (0, None))[0]

    from semantica.provenance import PostgresStorage

    restored = PostgresStorage._row_to_entry(entry.to_dict())

    assert restored.checksum_version == CHECKSUM_VERSION


@pytest.mark.parametrize("count", [0, 1, 5])
def test_sequence_numbers_are_contiguous(count: int) -> None:
    entries = add_edge_provenance.build_entries(rows(count), meta(), (10, "head-10"))

    assert [entry.sequence_id for entry in entries] == list(range(11, 11 + count))
