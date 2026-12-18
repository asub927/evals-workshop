import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEnvironment } from "../lib/ledger/environment";
import { assertSafeConceptRequest } from "../lib/ledger/fixtures";
import { FixtureSecTransport, FaultInjectingSecTransport, SecTransportError } from "../lib/ledger/transport";
import { factCacheKey } from "../lib/ledger/schemas";
import { computeBackoffDelay, selectAnnualFact, selectLatestDuplicateRow } from "../lib/ledger/tools";
import { seededRandom } from "../lib/ledger/hash";
import type { SecFactRow } from "../lib/ledger/fixtures";

const REVENUE = "RevenueFromContractWithCustomerExcludingAssessedTax";
const RD = "ResearchAndDevelopmentExpense";
const NET_INCOME = "NetIncomeLoss";

test("selectAnnualFact picks the filed year's own row, not the FY2021/FY2022 comparatives", async () => {
  const transport = new FixtureSecTransport();
  const payload = await transport.fetchConcept({ cik: "0000320193", taxonomy: "us-gaap", tag: RD });
  const rows = payload.units.USD;

  // SEC quirk: all three rows in the FY2023 10-K carry fy=2023, fp=FY.
  const candidates = rows.filter(
    (row) => row.form === "10-K" && row.fp === "FY" && row.fy === 2023 && row.start && row.end,
  );
  assert.ok(candidates.length >= 3, "expected comparative rows sharing fy=2023");

  const selected = selectAnnualFact(rows, { fy: 2023, fp: "FY", form: "10-K" });
  assert.ok(selected);
  assert.equal(selected.val, 29_915_000_000);
  assert.equal(selected.accn, "0000320193-23-000106");
  assert.equal(selected.filed, "2023-11-03");
  assert.equal(selected.start, "2022-09-25");
  assert.equal(selected.end, "2023-09-30");

  const prior = selectAnnualFact(rows, { fy: 2022, fp: "FY", form: "10-K" });
  assert.ok(prior);
  assert.equal(prior.val, 26_251_000_000);
  assert.equal(prior.accn, "0000320193-22-000108");
});

test("selectLatestDuplicateRow finds the latest 10-K that repeats the same fact", async () => {
  const transport = new FixtureSecTransport();
  for (const [tag, value] of [
    [REVENUE, 383_285_000_000],
    [RD, 29_915_000_000],
    [NET_INCOME, 96_995_000_000],
  ] as const) {
    const rows = (await transport.fetchConcept({ cik: "0000320193", taxonomy: "us-gaap", tag })).units.USD;
    const selected = selectAnnualFact(rows, { fy: 2023, fp: "FY", form: "10-K" });
    assert.ok(selected, tag);
    assert.equal(selected.val, value);
    const latest = selectLatestDuplicateRow(rows, selected);
    assert.equal(latest.accn, "0000320193-25-000079", tag);
    assert.equal(latest.filed, "2025-10-31", tag);
    assert.equal(latest.val, value, tag);
    // Same period as the evidence row, just restated in a later filing.
    assert.equal(latest.start, selected.start);
    assert.equal(latest.end, selected.end);
  }
});

test("FaultInjectingSecTransport fails the first N attempts then reaches the source", async () => {
  const env = await loadEnvironment("demo-3-flaws");
  assert.equal(env.retry.maxAttempts, 4);
  const transport = new FaultInjectingSecTransport(new FixtureSecTransport(), env);
  const request = { cik: "0000320193", taxonomy: "us-gaap", tag: REVENUE };

  for (const attempt of [1, 2, 3]) {
    await assert.rejects(transport.fetchConcept(request), (error: unknown) => {
      assert.ok(error instanceof SecTransportError);
      assert.equal(error.kind, "http_error");
      assert.equal(error.status, 503);
      assert.match(error.message, new RegExp(`attempt ${attempt}`));
      return true;
    });
  }
  const payload = await transport.fetchConcept(request);
  assert.equal(payload.tag, REVENUE);
  assert.ok(payload.units.USD.length > 0);
});

test("FaultInjectingSecTransport counts attempts per tag and lets a 403 fail fast without retries", async () => {
  const env = await loadEnvironment("demo-3-flaws");
  const transport = new FaultInjectingSecTransport(new FixtureSecTransport(), env);
  const rd = { cik: "0000320193", taxonomy: "us-gaap", tag: RD };

  await assert.rejects(transport.fetchConcept(rd), (error: unknown) => {
    assert.ok(error instanceof SecTransportError);
    assert.equal(error.status, 403);
    return true;
  });
  // A second call for the same tag is still served the fault (failFirst 999).
  await assert.rejects(transport.fetchConcept(rd), (error: unknown) => {
    assert.ok(error instanceof SecTransportError);
    assert.equal(error.status, 403);
    assert.match(error.message, /attempt 2/);
    return true;
  });
  // Another tag has its own counter.
  const netIncome = await transport.fetchConcept({ cik: "0000320193", taxonomy: "us-gaap", tag: NET_INCOME });
  assert.equal(netIncome.tag, NET_INCOME);
});

test("safe request guards reject traversal and malformed identifiers", async () => {
  assert.throws(() => assertSafeConceptRequest({ cik: "0000320193", taxonomy: "us-gaap", tag: "../../etc/passwd" }));
  assert.throws(() => assertSafeConceptRequest({ cik: "123", taxonomy: "us-gaap", tag: "NetIncomeLoss" }));
  assert.throws(() => assertSafeConceptRequest({ cik: "0000320193", taxonomy: "us-gaap;drop", tag: "NetIncomeLoss" }));
  const missing = await new FixtureSecTransport()
    .fetchConcept({ cik: "0000320193", taxonomy: "us-gaap", tag: "GrossProfit" })
    .catch((error: unknown) => error);
  assert.ok(missing instanceof SecTransportError);
  assert.equal(missing.kind, "not_found");
});

test("demo environment seeds the R&D FY2023 key with the stale FY2022 warm-cache fact", async () => {
  const env = await loadEnvironment("demo-3-flaws");
  const key = factCacheKey({
    cik: "0000320193",
    taxonomy: "us-gaap",
    tag: RD,
    fy: 2023,
    fp: "FY",
    form: "10-K",
  });
  const cached = env.cache[key];
  assert.ok(cached);
  assert.equal(cached.val, 26_251_000_000);
  assert.equal(cached.start, "2021-09-26");
  assert.equal(cached.end, "2022-09-24");
  assert.equal(cached.fy, 2022);
  assert.equal(cached.accn, "0000320193-22-000108");
  // The stale entry is not the label for FY2023 R&D (29,915M).
  assert.notEqual(cached.val, 29_915_000_000);
  assert.equal(env.fallback.mode, "silent");
  assert.deepEqual(env.citation, { mode: "latest_filing", tags: ["NetIncomeLoss"] });
  assert.equal(env.verify.citationScope, "filing");
});

test("computeBackoffDelay honours backoff shape, cap and seeded jitter", () => {
  const policy = {
    maxAttempts: 4,
    baseDelayMs: 250,
    backoff: "exponential" as const,
    jitter: false,
    maxDelayMs: 600,
    retryOn: [503],
    retryOnTimeout: true,
  };
  assert.equal(computeBackoffDelay(policy, 1, () => 0.5), 250);
  assert.equal(computeBackoffDelay(policy, 2, () => 0.5), 500);
  assert.equal(computeBackoffDelay(policy, 3, () => 0.5), 600);
  assert.equal(computeBackoffDelay({ ...policy, backoff: "fixed" }, 3, () => 0.5), 250);

  const jittered = { ...policy, jitter: true, maxDelayMs: 2_000 };
  const random = seededRandom("backoff-test");
  for (const failed of [1, 2, 3, 4]) {
    const delay = computeBackoffDelay(jittered, failed, random);
    const capped = Math.min(250 * 2 ** (failed - 1), 2_000);
    assert.ok(delay >= 0 && delay <= capped);
  }
  // Same seed, same sequence.
  const a = seededRandom("same");
  const b = seededRandom("same");
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test("selectAnnualFact returns null when no row matches the requested filing year", () => {
  const rows: SecFactRow[] = [
    { start: "2022-09-25", end: "2023-09-30", val: 1, accn: "0000320193-23-000106", fy: 2023, fp: "FY", form: "10-K", filed: "2023-11-03" },
  ];
  assert.equal(selectAnnualFact(rows, { fy: 2016, fp: "FY", form: "10-K" }), null);
});
