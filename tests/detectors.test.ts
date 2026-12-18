import assert from "node:assert/strict";
import { test } from "node:test";
import { detectFlaws, RETRY_STORM_MIN_ATTEMPTS } from "../lib/ledger/detectors";
import type { SpanRecord } from "../lib/ledger/types";

function span(name: string, attributes: Record<string, unknown>, spanId = Math.random().toString(16).slice(2)): SpanRecord {
  return {
    traceId: "t".repeat(32),
    spanId,
    parentSpanId: null,
    name,
    kind: 0,
    startTime: "2026-01-01T00:00:00.000Z",
    endTime: "2026-01-01T00:00:00.001Z",
    durationMs: 1,
    status: { code: "OK" },
    attributes,
    events: [],
    resource: {},
  };
}

function fetchSpan(attempt: number, outcome: "ok" | "http_error", tag = "ResearchAndDevelopmentExpense"): SpanRecord {
  return span("sec.fetch", {
    "ledger.request.tag": tag,
    "ledger.retry.attempt": attempt,
    "ledger.fetch.outcome": outcome,
  });
}

test("retry-storm fires at the attempt threshold, counting failed attempts in any delivery order", () => {
  assert.equal(RETRY_STORM_MIN_ATTEMPTS, 3);

  // Two attempts are normal retry behaviour.
  assert.deepEqual(detectFlaws([fetchSpan(2, "ok"), fetchSpan(1, "http_error")]), []);

  // Three attempts trip the detector; spans may arrive out of order.
  const storm = detectFlaws([fetchSpan(3, "http_error"), fetchSpan(1, "http_error"), fetchSpan(2, "http_error")]);
  assert.equal(storm.length, 1);
  assert.equal(storm[0]?.flaw, "retry-storm");
  assert.equal(storm[0]?.layer, "L5");
  // Evidence covers the retries (attempt 2 and 3), and the summary reflects attempt order.
  assert.equal(storm[0]?.evidenceSpanIds.length, 2);
  assert.match(storm[0]?.summary ?? "", /made 3 attempts \(3 failed, final outcome http_error\)/);
});

test("retry-storm groups attempts per tag", () => {
  const spans = [fetchSpan(2, "ok", "NetIncomeLoss"), fetchSpan(1, "http_error", "NetIncomeLoss"), fetchSpan(1, "ok", "RevenueFromContractWithCustomerExcludingAssessedTax")];
  assert.deepEqual(detectFlaws(spans), []);
});

test("silent-fallback fires only when the cache answered without disclosure", () => {
  const base = {
    "ledger.request.tag": "ResearchAndDevelopmentExpense",
    "ledger.evidence.source": "cache",
    "ledger.citation.accession": "0000320193-22-000108",
    "ledger.fallback.cached_at": "2022-11-02T06:05:00.000Z",
  };
  const silent = detectFlaws([span("xbrl.normalize", { ...base, "ledger.fallback.used": true, "ledger.fallback.disclosed": false })]);
  assert.equal(silent.length, 1);
  assert.equal(silent[0]?.flaw, "silent-fallback");
  assert.equal(silent[0]?.layer, "L4");

  // Transparent fallback discloses the cache row: no flaw.
  assert.deepEqual(
    detectFlaws([span("xbrl.normalize", { ...base, "ledger.fallback.used": true, "ledger.fallback.disclosed": true })]),
    [],
  );
  // A normal SEC path carries no cache marker.
  assert.deepEqual(
    detectFlaws([span("xbrl.normalize", { ...base, "ledger.evidence.source": "sec", "ledger.fallback.used": false })]),
    [],
  );
});

test("citation-drift fires on a factual accession mismatch only", () => {
  const attrs = {
    "ledger.request.tag": "NetIncomeLoss",
    "ledger.citation.accession": "0000320193-25-000079",
    "ledger.citation.filed": "2025-10-31",
    "ledger.evidence.accn": "0000320193-23-000106",
    "ledger.evidence.filed": "2023-11-03",
    "ledger.fallback.used": false,
    "ledger.evidence.source": "sec",
  };
  const drift = detectFlaws([span("xbrl.normalize", { ...attrs, "ledger.citation.matches_evidence": false })]);
  assert.equal(drift.length, 1);
  assert.equal(drift[0]?.flaw, "citation-drift");
  assert.equal(drift[0]?.layer, "L2");
  assert.match(drift[0]?.summary ?? "", /0000320193-25-000079/);
  assert.match(drift[0]?.summary ?? "", /0000320193-23-000106/);

  assert.deepEqual(detectFlaws([span("xbrl.normalize", { ...attrs, "ledger.citation.matches_evidence": true })]), []);
});

test("detections are ordered by layer", () => {
  const spans = [
    span("xbrl.normalize", {
      "ledger.request.tag": "RevenueFromContractWithCustomerExcludingAssessedTax",
      "ledger.fallback.used": false,
      "ledger.evidence.source": "sec",
      "ledger.citation.matches_evidence": false,
      "ledger.citation.accession": "later",
      "ledger.evidence.accn": "original",
    }),
    fetchSpan(3, "ok", "RevenueFromContractWithCustomerExcludingAssessedTax"),
    fetchSpan(2, "http_error", "RevenueFromContractWithCustomerExcludingAssessedTax"),
    fetchSpan(1, "http_error", "RevenueFromContractWithCustomerExcludingAssessedTax"),
  ];
  const flaws = detectFlaws(spans).map((detection) => detection.flaw);
  assert.deepEqual(flaws, ["citation-drift", "retry-storm"]);
});
