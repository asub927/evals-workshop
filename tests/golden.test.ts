import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { loadGoldenSet, loadQuestionBank, toPublicQuestion } from "../lib/ledger/golden";
import { GoldenSetFileSchema, type GoldenSetFile } from "../lib/ledger/schemas";
import { selectAnnualFact } from "../lib/ledger/tools";
import { FixtureSecTransport } from "../lib/ledger/transport";

async function readFileSchema(file: string): Promise<GoldenSetFile> {
  const parsed: unknown = JSON.parse(await readFile(path.join("data", "golden", file), "utf8"));
  return GoldenSetFileSchema.parse(parsed);
}

test("golden set, public view and sealed view are internally consistent", async () => {
  const golden = await loadGoldenSet();
  const publicSet = await readFileSchema("public.json");
  const sealed = await readFileSchema("sealed.json");
  const bank = await loadQuestionBank();

  assert.equal(golden.questions.length, bank.questions.length);
  assert.equal(publicSet.questions.length + sealed.questions.length, golden.questions.length);

  const total = Object.values(golden.counts).reduce((sum, count) => sum + count, 0);
  assert.equal(total, golden.questions.length);

  const goldenIds = new Set(golden.questions.map((question) => question.id));
  for (const question of [...publicSet.questions, ...sealed.questions]) {
    assert.ok(goldenIds.has(question.id), `${question.id} is not in golden-set.json`);
  }
  const publicIds = new Set(publicSet.questions.map((question) => question.id));
  assert.equal(sealed.questions.some((question) => publicIds.has(question.id)), false);

  // Public never contains held-out labels; sealed contains nothing else.
  assert.equal(publicSet.questions.some((question) => question.split === "held-out"), false);
  assert.equal(publicSet.counts["held-out"], 0);
  assert.ok(sealed.questions.length >= 1);
  assert.ok(sealed.questions.every((question) => question.split === "held-out" && question.kind === "answerable"));
  assert.equal(sealed.counts["held-out"], sealed.questions.length);

  // Every ring exists in the starter set, and the demo questions are pinned to seed.
  for (const split of ["seed", "held-out", "abstention", "adversarial"] as const) {
    assert.ok(golden.counts[split] >= 1, `no questions in split ${split}`);
  }
  for (const id of ["apple-fy2023-revenue", "apple-fy2023-rd", "apple-fy2023-net-income"]) {
    assert.equal(golden.questions.find((question) => question.id === id)?.split, "seed", id);
  }

  // Abstention and adversarial prompts carry no labels.
  for (const question of golden.questions) {
    if (question.kind !== "answerable") {
      assert.equal(question.label, undefined, question.id);
      assert.equal(question.split, question.kind, question.id);
    } else {
      assert.ok(question.label, question.id);
      assert.ok(question.company && question.concept && question.period, question.id);
    }
  }
});

test("every answerable label is the fixture-selected annual fact (server-derived, not hand-typed)", async () => {
  const golden = await loadGoldenSet();
  const transport = new FixtureSecTransport();
  let checked = 0;

  for (const question of golden.questions) {
    if (question.kind !== "answerable") continue;
    assert.ok(question.company && question.concept && question.period && question.label, question.id);
    const payload = await transport.fetchConcept({
      cik: question.company.cik,
      taxonomy: question.concept.taxonomy,
      tag: question.concept.tag,
    });
    const selected = selectAnnualFact(payload.units.USD, {
      fy: question.period.fy,
      fp: question.period.fp,
      form: question.period.form,
    });
    assert.ok(selected, `${question.id}: no matching fact in fixture`);
    assert.deepEqual(question.label, {
      value: selected.val,
      unit: "USD",
      accession: selected.accn,
      form: selected.form,
      filed: selected.filed,
      start: selected.start,
      end: selected.end,
    });
    checked += 1;
  }
  assert.equal(checked, golden.counts.seed + golden.counts["held-out"]);
});

test("the browser-safe view of a question strips its label", async () => {
  const golden = await loadGoldenSet();
  const seed = golden.questions.find((question) => question.id === "apple-fy2023-revenue");
  assert.ok(seed);
  const publicView = toPublicQuestion(seed);
  assert.equal("label" in publicView, false);
  assert.equal(seed.label?.value, 383_285_000_000);
  assert.equal(publicView.prompt, seed.prompt);
  assert.equal(publicView.split, "seed");
});

test("the starter bank rejects malformed questions", async () => {
  const bank = await loadQuestionBank();
  const answerable = bank.questions.filter((question) => question.kind === "answerable");
  assert.ok(answerable.length >= 3);
  assert.ok(answerable.every((question) => question.label && question.expectedBehavior === "answer"));
  // A golden-set file without splits fails validation.
  const golden = await loadGoldenSet();
  assert.throws(() =>
    GoldenSetFileSchema.parse({
      ...golden,
      questions: golden.questions.map(({ split: _split, ...rest }) => rest),
    }),
  );
});
