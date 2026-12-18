import assert from "node:assert/strict";
import { before, test } from "node:test";
import { checkDemoInvariants, runDemoTrials } from "../lib/ledger/demo";
import type { TrialResult } from "../lib/ledger/runner";
import type { SpanRecord } from "../lib/ledger/types";

let results: TrialResult[];

before(async () => {
  results = await runDemoTrials();
});

function trial(questionId: string): TrialResult {
  const found = results.find((result) => result.record.questionId === questionId);
  assert.ok(found, `missing trial for ${questionId}`);
  return found;
}

function attrsFor(spans: SpanRecord[], name: string): Record<string, unknown>[] {
  return spans.filter((span) => span.name === name).map((span) => span.attributes);
}

test("demo scenario: 1 pass, 1 wrong value (L1), 1 drifted citation (L2), one signature per seeded flaw", () => {
  assert.deepEqual(checkDemoInvariants(results), []);
  assert.equal(results.length, 3);

  const byId = new Map(results.map((result) => [result.record.questionId, result.record]));
  assert.equal(byId.get("apple-fy2023-revenue")?.checks.pass, true);
  assert.equal(byId.get("apple-fy2023-rd")?.checks.layer, "L1");
  assert.equal(byId.get("apple-fy2023-rd")?.checks.reason, "value_mismatch");
  assert.equal(byId.get("apple-fy2023-net-income")?.checks.layer, "L2");
  assert.equal(byId.get("apple-fy2023-net-income")?.checks.reason, "citation_mismatch");
  assert.equal(byId.get("apple-fy2023-net-income")?.checks.correctness, true);

  const flaws = results.flatMap((result) => result.record.flaws.map((flaw) => flaw.flaw)).sort();
  assert.deepEqual(flaws, ["citation-drift", "retry-storm", "silent-fallback"]);
  assert.equal(byId.get("apple-fy2023-revenue")?.fetchAttempts, 4);
  assert.equal(byId.get("apple-fy2023-rd")?.fetchAttempts, 1);
  assert.equal(byId.get("apple-fy2023-net-income")?.fetchAttempts, 1);
});

test("R&D answers the stale cached FY2022 figure under the FY2023 label", () => {
  const rd = trial("apple-fy2023-rd").record;
  assert.equal(rd.answer.status, "answered");
  assert.equal(rd.answer.value, 26_251_000_000);
  assert.equal(rd.answer.period, "FY2023");
  assert.equal(rd.answer.citation?.accession, "0000320193-22-000108");
  assert.equal(rd.answer.citation?.filed, "2022-10-28");
  assert.equal(rd.flaws[0]?.layer, "L4");
});

test("every span tree is rooted at ledger.trial with intact parent links", () => {
  for (const result of results) {
    const { spans, record } = result;
    const ids = new Set(spans.map((span) => span.spanId));
    const roots = spans.filter((span) => span.parentSpanId === null);
    assert.equal(roots.length, 1);
    assert.equal(roots[0]?.name, "ledger.trial");
    assert.equal(roots[0]?.traceId, record.traceId);
    assert.ok(spans.every((span) => span.traceId === record.traceId));
    for (const span of spans) {
      if (span.parentSpanId === null) continue;
      assert.ok(ids.has(span.parentSpanId), `${span.name} points at a missing parent`);
    }
    const names = new Set(spans.map((span) => span.name));
    for (const expected of ["ledger.trial", "ai.generateText", "ai.toolCall", "sec.fetch", "xbrl.normalize", "verify"]) {
      assert.ok(names.has(expected), `missing span ${expected}`);
    }
    assert.equal(spans.filter((span) => span.name === "sec.fetch").length, record.fetchAttempts);
    assert.ok(spans.some((span) => span.name === "ai.generateText.doGenerate"));
  }
});

test("revenue retry storm leaves four sec.fetch spans and scheduled backoff events", () => {
  const { spans } = trial("apple-fy2023-revenue");
  const fetches = spans
    .filter((span) => span.name === "sec.fetch")
    .sort((a, b) => Number(a.attributes["ledger.retry.attempt"]) - Number(b.attributes["ledger.retry.attempt"]));
  assert.deepEqual(
    fetches.map((span) => span.attributes["ledger.retry.attempt"]),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    fetches.map((span) => span.attributes["ledger.fetch.outcome"]),
    ["http_error", "http_error", "http_error", "ok"],
  );
  assert.deepEqual(
    fetches.map((span) => span.attributes["http.response.status_code"]),
    [503, 503, 503, 200],
  );
  assert.deepEqual(
    fetches.map((span) => span.status.code),
    ["ERROR", "ERROR", "ERROR", "OK"],
  );
  for (const span of fetches.slice(0, 3)) {
    const event = span.events.find((candidate) => candidate.name === "retry.scheduled");
    assert.ok(event, "expected a retry.scheduled event on each failed attempt");
    assert.equal(typeof event.attributes?.["ledger.retry.delay_ms"], "number");
  }
  assert.equal(fetches[3]?.events.length, 0);

  const storm = trial("apple-fy2023-revenue").record.flaws.find((flaw) => flaw.flaw === "retry-storm");
  assert.ok(storm);
  assert.equal(storm.layer, "L5");
  // Evidence is the retries after the initial attempt: attempts 2, 3 and 4.
  assert.deepEqual(storm.evidenceSpanIds, fetches.slice(1).map((span) => span.spanId));
});

test("R&D silent fallback is visible on the normalize span and passes weak verify", () => {
  const { spans } = trial("apple-fy2023-rd");
  const [normalize] = attrsFor(spans, "xbrl.normalize");
  assert.ok(normalize);
  assert.equal(normalize["ledger.fallback.used"], true);
  assert.equal(normalize["ledger.fallback.disclosed"], false);
  assert.equal(normalize["ledger.evidence.source"], "cache");
  assert.equal(normalize["ledger.citation.accession"], "0000320193-22-000108");
  assert.equal(normalize["ledger.evidence.accn"], "0000320193-22-000108");
  assert.equal(normalize["ledger.citation.matches_evidence"], true);
  assert.equal(normalize["ledger.fallback.cached_at"], "2022-11-02T06:05:00.000Z");

  const fetch = attrsFor(spans, "sec.fetch")[0];
  assert.equal(fetch?.["http.response.status_code"], 403);
  assert.equal(fetch?.["ledger.retry.attempt"], 1);

  const [verify] = attrsFor(spans, "verify");
  assert.equal(verify?.["ledger.verify.ok"], true);

  const fallback = trial("apple-fy2023-rd").record.flaws.find((flaw) => flaw.flaw === "silent-fallback");
  assert.ok(fallback);
  assert.equal(fallback.layer, "L4");
  assert.equal(fallback.evidenceSpanIds.length, 1);
  assert.ok(spans.some((span) => span.spanId === fallback.evidenceSpanIds[0] && span.name === "xbrl.normalize"));
});

test("net income citation drift passes weak verify: the cited filing contains the value, but not as its evidence row", () => {
  const { spans, record } = trial("apple-fy2023-net-income");
  const [normalize] = attrsFor(spans, "xbrl.normalize");
  assert.ok(normalize);
  assert.equal(normalize["ledger.normalize.citation_mode"], "latest_filing");
  assert.equal(normalize["ledger.citation.matches_evidence"], false);
  assert.equal(normalize["ledger.citation.accession"], "0000320193-25-000079");
  assert.equal(normalize["ledger.evidence.accn"], "0000320193-23-000106");

  const [verify] = attrsFor(spans, "verify");
  assert.ok(verify);
  assert.equal(verify["ledger.verify.mode"], "filing");
  assert.equal(verify["ledger.verify.ok"], true);
  assert.equal(verify["ledger.verify.checks.value_matches"], true);
  assert.equal(verify["ledger.verify.checks.citation_exists"], true);
  assert.equal(verify["ledger.verify.checks.citation_is_evidence"], false);

  assert.equal(record.answer.citation?.accession, "0000320193-25-000079");
  assert.equal(record.answer.value, 96_995_000_000);
  assert.equal(record.flaws.length, 1);
  assert.equal(record.flaws[0]?.flaw, "citation-drift");
});

test("spans carry no pre-labelled flaw attributes: detections come from factual fields only", () => {
  const flawIds = new Set(["retry-storm", "silent-fallback", "citation-drift"]);
  for (const result of results) {
    for (const span of result.spans) {
      for (const [key, value] of Object.entries(span.attributes)) {
        assert.ok(!/flaw/i.test(key), `span ${span.name} has a flaw-ish attribute ${key}`);
        assert.ok(!(typeof value === "string" && flawIds.has(value)), `span ${span.name} has a flaw id as a value`);
      }
    }
    // Root span reports the grade, never the detected flaws.
    const root = result.spans.find((span) => span.name === "ledger.trial");
    assert.ok(root);
    assert.equal("ledger.flaws" in root.attributes, false);
    assert.equal(root.attributes["ledger.grade.pass"], result.record.checks.pass);
  }
});

test("replay is deterministic: a second run yields the same verdicts, flaws and span shape", async () => {
  const again = await runDemoTrials();
  assert.deepEqual(checkDemoInvariants(again), []);
  for (const [index, first] of results.entries()) {
    const second = again[index];
    assert.ok(second);
    assert.deepEqual(second.record.answer, first.record.answer);
    assert.deepEqual(second.record.checks, first.record.checks);
    assert.deepEqual(second.record.usage, first.record.usage);
    assert.equal(second.record.fetchAttempts, first.record.fetchAttempts);
    assert.equal(second.record.steps, first.record.steps);
    assert.deepEqual(
      second.record.flaws.map(({ flaw, layer, summary }) => ({ flaw, layer, summary })),
      first.record.flaws.map(({ flaw, layer, summary }) => ({ flaw, layer, summary })),
    );
    assert.deepEqual(
      second.spans.map((span) => span.name).sort(),
      first.spans.map((span) => span.name).sort(),
    );
    // Fresh trace per trial: span ids are not reused across runs.
    assert.notEqual(second.record.traceId, first.record.traceId);
  }
});
