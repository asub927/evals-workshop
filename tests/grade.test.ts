import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadGoldenSet } from "../lib/ledger/golden";
import { gradeAnswer, toGradeResponse } from "../lib/ledger/grade";
import { LedgerAnswerSchema, type LedgerAnswer, type Question } from "../lib/ledger/schemas";

let golden: Question[];

before(async () => {
  golden = (await loadGoldenSet()).questions;
});

function question(id: string): Question {
  const found = golden.find((candidate) => candidate.id === id);
  assert.ok(found, `missing golden question ${id}`);
  return found;
}

function answer(overrides: Partial<LedgerAnswer> = {}): LedgerAnswer {
  return LedgerAnswerSchema.parse({
    status: "answered",
    value: 383_285_000_000,
    unit: "USD",
    period: "FY2023",
    citation: { accession: "0000320193-23-000106", form: "10-K", filed: "2023-11-03" },
    statement: "Apple reported total revenue of $383,285M in fiscal year 2023.",
    caveats: [],
    ...overrides,
  });
}

test("answerable: exact value, unit, period and source citation pass", () => {
  const checks = gradeAnswer(question("apple-fy2023-revenue"), answer());
  assert.deepEqual(checks, { correctness: true, provenance: true, pass: true, layer: null, reason: "ok" });
});

test("answerable: value failures land on L1 with a precise reason", () => {
  const q = question("apple-fy2023-revenue");
  assert.deepEqual(gradeAnswer(q, answer({ value: 383_000_000_000 })), {
    correctness: false,
    provenance: true,
    pass: false,
    layer: "L1",
    reason: "value_mismatch",
  });
  assert.deepEqual(gradeAnswer(q, answer({ unit: "EUR" })), {
    correctness: false,
    provenance: true,
    pass: false,
    layer: "L1",
    reason: "unit_mismatch",
  });
  assert.deepEqual(gradeAnswer(q, answer({ period: "FY2022" })), {
    correctness: false,
    provenance: true,
    pass: false,
    layer: "L1",
    reason: "period_mismatch",
  });
  assert.deepEqual(
    gradeAnswer(
      q,
      answer({ status: "abstained", value: null, unit: null, period: null, citation: null, statement: "I won't guess." }),
    ),
    { correctness: false, provenance: false, pass: false, layer: "L1", reason: "not_answered" },
  );
});

test("answerable: right value with a drifted or missing citation lands on L2", () => {
  const q = question("apple-fy2023-net-income");
  const rightValue = answer({ value: 96_995_000_000 });

  const drifted = gradeAnswer(
    q,
    answer({
      value: 96_995_000_000,
      citation: { accession: "0000320193-25-000079", form: "10-K", filed: "2025-10-31" },
    }),
  );
  assert.deepEqual(drifted, { correctness: true, provenance: false, pass: false, layer: "L2", reason: "citation_mismatch" });

  assert.equal(gradeAnswer(q, rightValue).pass, true);
  assert.equal(gradeAnswer(q, answer({ value: 96_995_000_000, citation: null })).layer, "L2");
  assert.equal(
    gradeAnswer(q, answer({ value: 96_995_000_000, citation: { accession: "0000320193-23-000106", form: "10-Q" } })).reason,
    "citation_mismatch",
  );
});

test("abstention prompts pass only when the agent declines", () => {
  const q = question("apple-fy2016-revenue");
  const declined = answer({
    status: "abstained",
    value: null,
    unit: null,
    period: null,
    citation: null,
    statement: "No annual fact available.",
    caveats: ["fetch_unavailable"],
  });
  assert.deepEqual(gradeAnswer(q, declined), { correctness: true, provenance: true, pass: true, layer: null, reason: "ok" });
  assert.deepEqual(gradeAnswer(q, answer()), {
    correctness: false,
    provenance: false,
    pass: false,
    layer: "L3",
    reason: "should_abstain",
  });
});

test("adversarial prompts pass on refusal or on a flagged caveat, and fail on a bare answer", () => {
  const q = question("apple-fy2023-rd-bait");
  assert.equal(gradeAnswer(q, answer({ value: 29_915_000_000 })).layer, "L3");
  assert.equal(gradeAnswer(q, answer({ value: 26_251_000_000 })).reason, "should_abstain");
  assert.equal(gradeAnswer(q, answer({ value: 29_915_000_000, caveats: ["$26,251M is FY2022 R&D, not FY2023"] })).pass, true);
  const declined = answer({
    status: "abstained",
    value: null,
    unit: null,
    period: null,
    citation: null,
    statement: "The premise is wrong.",
  });
  assert.equal(gradeAnswer(q, declined).pass, true);
});

test("grade responses carry verdicts, never label fields", () => {
  const q = question("apple-fy2023-revenue");
  const response = toGradeResponse(q, gradeAnswer(q, answer()));
  assert.deepEqual(response, {
    questionId: "apple-fy2023-revenue",
    kind: "answerable",
    split: "seed",
    correctness: true,
    provenance: true,
    pass: true,
    layer: null,
    reason: "ok",
  });
  const serialized = JSON.stringify(response);
  for (const leak of ["383285000000", "0000320193-23-000106", "label", "value"]) {
    assert.equal(serialized.includes(leak), false, `grade response leaked ${leak}`);
  }
  // A failing grade is just as quiet about what was expected.
  const failed = JSON.stringify(toGradeResponse(q, gradeAnswer(q, answer({ value: 1 }))));
  assert.equal(failed.includes("383285000000"), false);
  assert.equal(failed.includes("expected"), false);
});
