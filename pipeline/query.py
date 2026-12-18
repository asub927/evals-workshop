#!/usr/bin/env python3
"""Print a DuckDB summary of a Ledger Parquet corpus.

Usage:
    uv run python query.py ../data/corpus/demo
"""

from __future__ import annotations

import argparse
import pathlib
import sys

import duckdb


def sql_str(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def show(con: duckdb.DuckDBPyConnection, title: str, sql: str, widths: dict[str, int] | None = None) -> None:
    rows = con.execute(sql).fetchall()
    columns = [d[0] for d in con.description]
    widths = widths or {}

    def cell(column: str, value: object) -> str:
        if value is None:
            text = "—"
        elif isinstance(value, bool):
            text = "yes" if value else "no"
        elif isinstance(value, float):
            text = f"{value:.1f}"
        else:
            text = str(value)
        limit = widths.get(column)
        if limit and len(text) > limit:
            text = text[: limit - 1] + "…"
        return text

    rendered = [[cell(column, value) for column, value in zip(columns, row)] for row in rows]
    sizes = [len(column) for column in columns]
    for row in rendered:
        for i, value in enumerate(row):
            sizes[i] = max(sizes[i], len(value))

    print(f"\n{title}")
    print("  " + "  ".join(column.ljust(sizes[i]) for i, column in enumerate(columns)))
    print("  " + "  ".join("-" * size for size in sizes))
    for row in rendered:
        print("  " + "  ".join(value.ljust(sizes[i]) for i, value in enumerate(row)))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", help="directory with spans.parquet, trials.parquet and flaws.parquet")
    args = parser.parse_args()

    corpus = pathlib.Path(args.corpus).resolve()
    for name in ("spans.parquet", "trials.parquet", "flaws.parquet"):
        if not (corpus / name).exists():
            sys.exit(f"error: {corpus / name} is missing — run ingest.py first")

    con = duckdb.connect()
    for name in ("spans", "trials", "flaws"):
        con.execute(
            f"CREATE OR REPLACE VIEW {name} AS SELECT * FROM read_parquet({sql_str(str(corpus / f'{name}.parquet'))})"
        )

    total = con.execute("SELECT count(*) FROM trials").fetchone()[0]
    passed = con.execute("SELECT count(*) FROM trials WHERE passed").fetchone()[0]
    print(f"DuckDB over {corpus}")
    print(f"  {total} trials · {passed} pass · {total - passed} fail · "
          f"{con.execute('SELECT count(*) FROM spans').fetchone()[0]} spans · "
          f"{con.execute('SELECT count(*) FROM flaws').fetchone()[0]} flaw detections")

    show(
        con,
        "Trials  (trials.parquet)",
        """
        SELECT questionId,
               passed AS pass,
               failed_layer AS layer,
               grade_reason AS reason,
               json_extract_string(flaws, '$[*].flaw') AS flaws,
               fetchAttempts AS fetches, spanCount AS spans
        FROM trials
        ORDER BY questionId
        """,
        widths={"flaws": 22},
    )

    show(
        con,
        "Verdicts by layer",
        """
        SELECT coalesce(failed_layer, 'pass') AS layer, count(*) AS trials
        FROM trials
        GROUP BY 1
        ORDER BY 1
        """,
    )

    show(
        con,
        "Flaw detections  (flaws.parquet)",
        """
        SELECT questionId, flaw, layer, evidence_count AS evidence_spans, summary
        FROM flaws
        ORDER BY questionId, layer, flaw
        """,
        widths={"summary": 58},
    )

    show(
        con,
        "Cross-check: sec.fetch spans vs trial receipt",
        """
        SELECT t.questionId,
               t.fetchAttempts AS receipt_attempts,
               count(s.spanId) AS fetch_spans,
               max(s.fetch_attempt) AS max_attempt,
               string_agg(s.fetch_outcome, ',' ORDER BY s.fetch_attempt) AS outcomes
        FROM trials t
        LEFT JOIN spans s ON s.traceId = t.traceId AND s.name = 'sec.fetch'
        GROUP BY t.trialId, t.questionId, t.fetchAttempts
        ORDER BY t.questionId
        """,
    )

    show(
        con,
        "Span rows for apple-fy2023-rd  (spans.parquet)",
        """
        SELECT s.name, s.tool, s.fetch_attempt AS attempt, s.fetch_outcome AS outcome,
               s.fallback_used AS cache, s.fallback_disclosed AS disclosed,
               s.citation_matches_evidence AS cite_ok, s.status_code AS status
        FROM spans s JOIN trials t ON t.traceId = s.traceId
        WHERE t.questionId = 'apple-fy2023-rd'
        ORDER BY s.startTime, s.spanId
        """,
    )


if __name__ == "__main__":
    main()
