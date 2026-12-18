#!/usr/bin/env python3
"""Turn Ledger trial logs (JSONL) into Parquet tables for DuckDB.

Usage:
    uv run python ingest.py --runs ../data/runs/demo --out ../data/corpus/demo

Reads   <runs>/trials.jsonl   one TrialRecord per line (lib/ledger/types.ts)
        <runs>/spans.jsonl    one SpanRecord per line
Writes  <out>/spans.parquet   one row per span + extracted factual columns
        <out>/trials.parquet  one row per trial (checks, usage, flaws kept as JSON)
        <out>/flaws.parquet   one row per detected flaw (trial x flaw)

The Parquet files are the hand-off to the browser lab (DuckDB-WASM) and to
query.py. No expected answers live here: grading happens in trials.jsonl via
the golden set, and answers never appear in the corpus.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

import duckdb


def sql_str(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


SPAN_COLUMNS = """
    'traceId': 'VARCHAR',
    'spanId': 'VARCHAR',
    'parentSpanId': 'VARCHAR',
    'name': 'VARCHAR',
    'kind': 'INTEGER',
    'startTime': 'VARCHAR',
    'endTime': 'VARCHAR',
    'durationMs': 'DOUBLE',
    'status': 'STRUCT(code VARCHAR, message VARCHAR)',
    'attributes': 'JSON',
    'events': 'JSON',
    'resource': 'JSON'
"""

TRIAL_COLUMNS = """
    'trialId': 'VARCHAR',
    'traceId': 'VARCHAR',
    'configId': 'VARCHAR',
    'questionId': 'VARCHAR',
    'trialIndex': 'INTEGER',
    'envId': 'VARCHAR',
    'mode': 'VARCHAR',
    'modelId': 'VARCHAR',
    'startedAt': 'VARCHAR',
    'durationMs': 'DOUBLE',
    'answer': 'JSON',
    'steps': 'INTEGER',
    'usage': 'STRUCT(inputTokens BIGINT, outputTokens BIGINT, totalTokens BIGINT)',
    'checks': 'STRUCT(correctness BOOLEAN, provenance BOOLEAN, pass BOOLEAN, layer VARCHAR, reason VARCHAR)',
    'flaws': 'JSON',
    'spanCount': 'INTEGER',
    'fetchAttempts': 'INTEGER'
"""


def require_non_empty(path: pathlib.Path, hint: str) -> None:
    if not path.exists() or path.stat().st_size == 0:
        sys.exit(f"error: {path} is missing or empty ({hint})")


def build_flaw_rows(trials_path: pathlib.Path) -> list[tuple]:
    rows: list[tuple] = []
    for line in trials_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        trial = json.loads(line)
        for flaw in trial.get("flaws", []):
            evidence = flaw.get("evidenceSpanIds", [])
            rows.append(
                (
                    trial["trialId"],
                    trial["configId"],
                    trial["questionId"],
                    trial["trialIndex"],
                    flaw["flaw"],
                    flaw["layer"],
                    flaw["summary"],
                    len(evidence),
                    json.dumps(evidence),
                )
            )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--runs", required=True, help="directory with trials.jsonl and spans.jsonl")
    parser.add_argument("--out", required=True, help="directory for the Parquet output")
    args = parser.parse_args()

    runs = pathlib.Path(args.runs).resolve()
    out = pathlib.Path(args.out).resolve()
    trials_path = runs / "trials.jsonl"
    spans_path = runs / "spans.jsonl"
    require_non_empty(trials_path, "run `pnpm demo` or `pnpm corpus` first")
    require_non_empty(spans_path, "run `pnpm demo` or `pnpm corpus` first")
    out.mkdir(parents=True, exist_ok=True)

    con = duckdb.connect()
    con.execute(
        f"CREATE OR REPLACE TABLE raw_spans AS SELECT * FROM read_json("
        f"{sql_str(str(spans_path))}, format = 'newline_delimited', columns = {{{SPAN_COLUMNS}}})"
    )
    con.execute(
        """
        CREATE OR REPLACE TABLE spans AS
        SELECT
            traceId,
            spanId,
            parentSpanId,
            name,
            kind,
            startTime,
            endTime,
            durationMs,
            status.code AS status_code,
            status.message AS status_message,
            attributes,
            events,
            resource,
            json_extract_string(attributes, '$."ledger.tool.name"') AS tool,
            json_extract_string(attributes, '$."ledger.request.tag"') AS tag,
            TRY_CAST(json_extract_string(attributes, '$."ledger.retry.attempt"') AS INTEGER) AS fetch_attempt,
            json_extract_string(attributes, '$."ledger.fetch.outcome"') AS fetch_outcome,
            TRY_CAST(json_extract_string(attributes, '$."ledger.fallback.used"') AS BOOLEAN) AS fallback_used,
            TRY_CAST(json_extract_string(attributes, '$."ledger.fallback.disclosed"') AS BOOLEAN) AS fallback_disclosed,
            TRY_CAST(json_extract_string(attributes, '$."ledger.citation.matches_evidence"') AS BOOLEAN)
                AS citation_matches_evidence,
            TRY_CAST(json_extract_string(attributes, '$."ledger.verify.ok"') AS BOOLEAN) AS verify_ok
        FROM raw_spans
        """
    )

    con.execute(
        f"CREATE OR REPLACE TABLE raw_trials AS SELECT * FROM read_json("
        f"{sql_str(str(trials_path))}, format = 'newline_delimited', columns = {{{TRIAL_COLUMNS}}})"
    )
    con.execute(
        """
        CREATE OR REPLACE TABLE trials AS
        SELECT
            trialId,
            traceId,
            configId,
            questionId,
            trialIndex,
            envId,
            mode,
            modelId,
            startedAt,
            durationMs,
            answer,
            steps,
            usage,
            checks,
            flaws,
            spanCount,
            fetchAttempts,
            checks.pass AS passed,
            checks.layer AS failed_layer,
            checks.reason AS grade_reason
        FROM raw_trials
        """
    )

    con.execute(
        """
        CREATE OR REPLACE TABLE flaws (
            trialId VARCHAR,
            configId VARCHAR,
            questionId VARCHAR,
            trialIndex INTEGER,
            flaw VARCHAR,
            layer VARCHAR,
            summary VARCHAR,
            evidence_count INTEGER,
            evidenceSpanIds JSON
        )
        """
    )
    flaw_rows = build_flaw_rows(trials_path)
    if flaw_rows:
        con.executemany("INSERT INTO flaws VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", flaw_rows)

    for table, file_name in (("spans", "spans.parquet"), ("trials", "trials.parquet"), ("flaws", "flaws.parquet")):
        target = out / file_name
        con.execute(f"COPY (SELECT * FROM {table}) TO {sql_str(str(target))} (FORMAT PARQUET, COMPRESSION ZSTD)")
        count = con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        print(f"  {file_name:<16} {count:>5} rows  {target.stat().st_size:>7} bytes")

    print(f"wrote {out}")


if __name__ == "__main__":
    main()
