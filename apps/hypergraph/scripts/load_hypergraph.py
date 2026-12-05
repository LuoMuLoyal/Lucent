"""Load the drug knowledge hypergraph from the DrugBank parquet.

Two passes:

* ``--schema`` replays ``scripts/schema.tql``. TypeDB's ``define`` is a no-op for
  a type that already matches, so this is safe to re-run.
* the default pass reads ``drugbank_drugs.parquet`` and writes the P0 subset:
  drugs, molecules, ``acts-on`` (with its action and organism), pathways and
  ``pathway-membership`` — the last one being the genuinely n-ary relation the
  property graph could not express.

Evidence (``article`` / ``supported-by``) is deliberately **not** loaded here: the
schema carries it, and wiring it before the n-ary shape has been shown to answer
something useful would only lengthen the loop. It lands in P1.

Idempotency: ``drugbank-id``, ``molecule-id`` and ``smpdb-id`` are ``@key``, so a
second run's ``insert`` is refused by the store. Those refusals are counted as
"skipped" rather than treated as failures, which makes a re-run a no-op without a
read-check per item.

Run from ``apps/hypergraph``::

    uv run python scripts/load_hypergraph.py --schema
    uv run python scripts/load_hypergraph.py --limit 500
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pyarrow import parquet

APP_ROOT = Path(__file__).resolve().parents[1]
#: apps/hypergraph → apps → Lucent → Lumos, then the data archive.
SOURCE = APP_ROOT.parents[2] / "DrugDataBase" / "derived" / "drugbank" / "drugbank_drugs.parquet"
SCHEMA = Path(__file__).resolve().parent / "schema.tql"

#: Source rows per reported progress tick.
#: 一个写事务里放多少条语句。事务开销曾把 P0 的吞吐压到 ~16 行/秒，
#: 批量之后 1000 行只需 206 秒；1 万行不批量则要跑一小时以上。
WRITE_BATCH_SIZE = 500

PROGRESS_EVERY = 500

#: 一个通路至少要有这么多成员，才值得写进超图。单成员的"成员关系"就是二元边，
#: 属性图本来就能表达；写进去只会把 n 元形态藏在噪声里。
MIN_PATHWAY_MEMBERS = 2

_COLUMNS = ["drugbank_id", "name", "cas_number", "average_mass", "groups", "targets", "pathways"]


@dataclass
class Tally:
    """What the loader wrote, and what it refused to write twice."""

    rows: int = 0
    statements: int = 0
    skipped: Counter[str] = field(default_factory=Counter)


def rows(limit: int | None) -> Iterator[dict[str, Any]]:
    """Yield source rows, newest batch at a time."""
    table = parquet.ParquetFile(SOURCE)
    seen = 0
    for batch in table.iter_batches(columns=_COLUMNS):
        for row in batch.to_pylist():
            if limit is not None and seen >= limit:
                return
            seen += 1
            yield row


def decode(value: Any) -> Any:  # noqa: ANN401 - JSON payload, shape unknown by design
    """Decode a JSON-encoded column, tolerating DrugBank's literal nulls."""
    if isinstance(value, (str, bytes)):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return None
    return value


def as_list(value: Any, key: str) -> list[Any]:  # noqa: ANN401 - JSON payload
    """DrugBank wraps a single child in a dict and several in a list."""
    if isinstance(value, list):
        return value
    if isinstance(value, dict):
        inner = value.get(key, value)
        return inner if isinstance(inner, list) else [inner]
    return []


def text(value: Any) -> str:  # noqa: ANN401 - JSON scalar
    """Escape a value for a TypeQL double-quoted literal."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"')


def quoted(value: Any) -> str:  # noqa: ANN401 - JSON scalar
    """A TypeQL string literal."""
    return f'"{text(value)}"'


def statements_for(row: dict[str, Any]) -> list[str]:
    """Build the insert statements for one DrugBank row: the drug, its targets, its assertions.

    Every statement that links instances starts with ``match``: in TypeQL a query
    is one pipeline, so a variable cannot travel between two calls. Matching the
    drug by its key is the only way to relate a newly-written molecule to it.

    Pathways are **not** written here: one pathway is mentioned by every drug it
    contains, so per-row emission would insert it hundreds of times. They are
    merged across the batch by :func:`collect_pathways` and written once.
    """
    drugbank_id = row.get("drugbank_id")
    if not drugbank_id:
        return []
    drug_id = text(drugbank_id)

    attributes = [f"has drugbank-id {quoted(drugbank_id)}"]
    if row.get("name"):
        attributes.append(f"has name {quoted(row['name'])}")
    if row.get("cas_number"):
        attributes.append(f"has cas-number {quoted(row['cas_number'])}")
    if row.get("average_mass"):
        attributes.append(f"has mass {float(row['average_mass'])}")
    groups = [group.strip() for group in str(row.get("groups") or "").split(";") if group.strip()]
    attributes.extend(f"has groups {quoted(group)}" for group in groups)

    statements = [f"insert $d isa drug, {', '.join(attributes)};"]

    for target in as_list(decode(row.get("targets")), "target"):
        if not isinstance(target, dict):
            continue
        molecule_id = target.get("id") or target.get("name")
        if not molecule_id:
            continue
        molecule = text(molecule_id)
        molecule_name = target.get("name")
        name_clause = f", has name {quoted(molecule_name)}" if molecule_name else ""
        statements.append(f"insert $m isa molecule, has molecule-id {quoted(molecule_id)}{name_clause};")

        actions = [
            str(item.get("action") if isinstance(item, dict) else item)
            for item in as_list(target.get("actions"), "action")
            if item
        ] or ["unknown"]
        organism = target.get("organism")
        observations = "".join(f", has action {quoted(action)}" for action in actions)
        if organism:
            observations += f", has organism {quoted(organism)}"
        statements.append(
            f"match $d isa drug, has drugbank-id {quoted(drug_id)}; "
            f"$m isa molecule, has molecule-id {quoted(molecule)}; "
            f"insert $a isa acts-on (substance: $d, target: $m){observations};"
        )

    return statements


def collect_pathways(
    rows: list[dict[str, Any]],
    known_drugs: set[str],
) -> dict[str, dict[str, Any]]:
    """Merge every pathway mention into one plan per pathway, keeping only real n-ary ones.

    Two problems meet here, and both come from the shape of the source:

    * A pathway is repeated in the ``pathways`` list of every drug it contains, so
      inserting per row writes the same pathway tens of times (1000 rows mention
      56k pathway entries for 48k distinct pathways).
    * Most of those pathways list drugs outside this batch. Once the outsiders are
      filtered out, the pathway has **one** member left — and a one-member
      "membership" is a pair, which is exactly what the property graph already
      had. Importing them buys nothing and hides the n-ary shape behind noise.

    So a pathway is kept only when at least two of its members are in this batch.
    On 1000 rows that is 2,399 pathways out of 48,529 — the ones where the
    relation genuinely has several participants.
    """
    merged: dict[str, dict[str, Any]] = {}
    for row in rows:
        for pathway in as_list(decode(row.get("pathways")), "pathway"):
            if not isinstance(pathway, dict) or not pathway.get("smpdb-id"):
                continue
            smpdb_id = text(pathway["smpdb-id"])
            plan = merged.setdefault(
                smpdb_id,
                {"name": None, "category": None, "members": set()},
            )
            if plan["name"] is None and pathway.get("name"):
                plan["name"] = pathway["name"]
            if plan["category"] is None and pathway.get("category"):
                plan["category"] = pathway["category"]
            for member in as_list((pathway.get("drugs") or {}), "drug"):
                if not isinstance(member, dict):
                    continue
                member_id = member.get("drugbank-id")
                if member_id and text(member_id) in known_drugs:
                    plan["members"].add(text(member_id))

    return {key: plan for key, plan in merged.items() if len(plan["members"]) >= MIN_PATHWAY_MEMBERS}


def pathway_statements(pathways: dict[str, dict[str, Any]]) -> list[str]:
    """One insert per pathway, then one membership per member.

    成员来自 pathway 自己的 ``drugs`` 列表，**不是**"当前这行药"：只挂当前行会让
    ``pathway-membership`` 退化成一条二元边，"通路 × N 个药"这个 n 元形态就不存在了
    —— 而它正是超图相对属性图的正当理由。
    """
    out: list[str] = []
    for smpdb_id, plan in pathways.items():
        details = f"has smpdb-id {quoted(smpdb_id)}"
        if plan["name"]:
            details += f", has name {quoted(plan['name'])}"
        if plan["category"]:
            details += f", has category {quoted(plan['category'])}"
        out.append(f"insert $p isa pathway, {details};")
        out.extend(
            f"match $d isa drug, has drugbank-id {quoted(member_id)}; "
            f"$p isa pathway, has smpdb-id {quoted(smpdb_id)}; "
            f"insert (pathway: $p, member: $d) isa pathway-membership;"
            for member_id in sorted(plan["members"])
        )
    return out


def write_batched(
    driver: Any,  # noqa: ANN401 - driver object, unexported type
    database: str,
    statements: list[str],
    tally: Tally,
) -> None:
    """Write ``statements`` one transaction per batch.

    One transaction per statement is what capped the P0 run at ~16 rows/s: the
    commit cost dominated the query cost. Batching is the only way 10k rows is
    practical.

    A batch that fails is retried statement by statement, because the expected
    read here is a duplicate key on a re-run: inside a batch that surfaces as one
    failed commit, which would hide how many statements were actually skipped.
    """
    for start in range(0, len(statements), WRITE_BATCH_SIZE):
        batch = statements[start : start + WRITE_BATCH_SIZE]
        if _commit_all(driver, database, batch, tally):
            continue
        for statement in batch:
            _commit_all(driver, database, [statement], tally)


def _commit_all(
    driver: Any,  # noqa: ANN401 - driver object, unexported type
    database: str,
    statements: list[str],
    tally: Tally,
) -> bool:
    """Commit ``statements`` as one transaction; return whether it went through."""
    from typedb.driver import TransactionType  # noqa: PLC0415 - lazy, see the module docstring

    try:
        with driver.transaction(database, TransactionType.WRITE) as transaction:
            for statement in statements:
                transaction.query(statement)
            transaction.commit()
    except Exception as error:  # noqa: BLE001 - a duplicate key is expected on a re-run
        if len(statements) == 1:
            tally.skipped[type(error).__name__] += 1
            return True
        return False
    tally.statements += len(statements)
    return True


def main() -> int:
    """Load the P0 subset, reporting progress and every refusal it swallowed."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schema", action="store_true", help="Load scripts/schema.tql and exit.")
    parser.add_argument("--limit", type=int, default=None, help="Stop after N source rows.")
    parser.add_argument("--database", default=None, help="Database name; defaults to settings.")
    args = parser.parse_args()

    from typedb.driver import (  # noqa: PLC0415 - lazy, see the port's docstring
        Credentials,
        DriverOptions,
        DriverTlsConfig,
        TransactionType,
        TypeDB,
    )

    from knowledge_hypergraph.infrastructure import (  # noqa: PLC0415 - lazy, see the port's docstring
        TypeDbSettings,
    )

    settings = TypeDbSettings()
    if not settings.password:
        print("HYPERGRAPH_PASSWORD is not set; refusing to write.", file=sys.stderr)
        return 2
    database = args.database or settings.database
    if not SOURCE.is_file():
        print(f"source not found: {SOURCE}", file=sys.stderr)
        return 2

    with TypeDB.driver(
        settings.address,
        Credentials(settings.username, settings.password),
        DriverOptions(DriverTlsConfig.disabled()),
    ) as driver:
        if args.schema:
            with driver.transaction(database, TransactionType.SCHEMA) as transaction:
                transaction.query(SCHEMA.read_text(encoding="utf-8"))
                transaction.commit()
            print(f"schema loaded into {database}")
            return 0

        tally = Tally()
        started = time.perf_counter()
        selected = list(rows(args.limit))
        # 通路先跨行合并：同一个通路在它每个成员的 `pathways` 里都出现一次，逐行写
        # 会写几十遍；而过滤掉批次外的成员后只剩一个成员的通路，本质上就是二元边。
        known_drugs = {text(row["drugbank_id"]) for row in selected if row.get("drugbank_id")}
        pathways = collect_pathways(selected, known_drugs)
        print(f"  {len(selected)} rows, {len(pathways)} pathways with >=2 members in batch")

        def write(statements: list[str]) -> None:
            write_batched(driver, database, statements, tally)

        pending: list[str] = []
        for row in selected:
            tally.rows += 1
            pending.extend(statements_for(row))
            if len(pending) >= WRITE_BATCH_SIZE * 4:
                write(pending)
                pending = []
            if tally.rows % PROGRESS_EVERY == 0:
                elapsed = time.perf_counter() - started
                print(f"  {tally.rows} rows, {tally.statements} statements ({tally.rows / elapsed:.1f} rows/s)")
        write(pending)
        print(f"  writing {len(pathways)} pathways ...")
        write(pathway_statements(pathways))
        elapsed = time.perf_counter() - started
        print(
            f"loaded {tally.rows} rows as {tally.statements} statements in {elapsed:.1f}s; "
            f"skipped {dict(tally.skipped)}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
