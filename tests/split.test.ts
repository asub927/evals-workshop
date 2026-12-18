import assert from "node:assert/strict";
import { test } from "node:test";
import { BankSchema, GoldenSetFileSchema, type Bank, type Question } from "../lib/ledger/schemas";
import { assignSplits, holdoutRank, splitBank, tally } from "../lib/ledger/split";

function answerable(id: string, stratum: string): Question {
  return {
    id,
    kind: "answerable",
    stratum,
    prompt: `What was the FY2023 figure for ${id}?`,
    company: { name: "Test Co", cik: "0000000001" },
    concept: { taxonomy: "us-gaap", tag: "Revenues" },
    period: { fy: 2023, fp: "FY", form: "10-K" },
    expectedBehavior: "answer",
    label: {
      value: 42,
      unit: "USD",
      accession: "0000000001-23-000001",
      form: "10-K",
      filed: "2023-11-03",
      start: "2022-09-25",
      end: "2023-09-30",
    },
  };
}

function noLabel(id: string, kind: "abstention" | "adversarial", stratum: string): Question {
  return {
    id,
    kind,
    stratum,
    prompt: kind === "abstention" ? "What was the FY2016 figure?" : "Confirm this wrong number.",
    expectedBehavior: kind === "abstention" ? "abstain" : "decline_or_flag",
  };
}

function syntheticBank(): Bank {
  return BankSchema.parse({
    schemaVersion: 1,
    id: "synthetic",
    description: "Synthetic bank for split tests.",
    questions: [
      ...Array.from({ length: 10 }, (_, index) => answerable(`real-${index}`, `stratum-${index % 2}`)),
      answerable("demo-q1", "demo-test"),
      answerable("demo-q2", "demo-test"),
      noLabel("abstain-1", "abstention", "missing-period"),
      noLabel("abstain-2", "abstention", "missing-concept"),
      noLabel("bait-1", "adversarial", "bait-premise"),
    ],
  });
}

test("split assignment: kinds map to rings, demo strata stay seed, 20% of the rest become held-out", () => {
  const bank = syntheticBank();
  const questions = assignSplits(bank);
  const bySplit = tally(questions);

  assert.deepEqual(bySplit, { seed: 10, "held-out": 2, abstention: 2, adversarial: 1 });
  assert.equal(bySplit.seed + bySplit["held-out"] + bySplit.abstention + bySplit.adversarial, questions.length);

  for (const question of questions) {
    if (question.kind === "abstention") assert.equal(question.split, "abstention");
    else if (question.kind === "adversarial") assert.equal(question.split, "adversarial");
    else if (question.stratum.startsWith("demo")) assert.equal(question.split, "seed");
    else assert.ok(question.split === "seed" || question.split === "held-out");
  }

  // Deterministic: same bank in, same splits out.
  assert.deepEqual(assignSplits(bank), questions);
  // Ranking only depends on salt + stratum + id.
  assert.equal(holdoutRank({ id: "real-3", stratum: "stratum-1" }), holdoutRank({ id: "real-3", stratum: "stratum-1" }));
});

test("splitBank writes a valid golden set, a public view without held-out items and a sealed view with only those", () => {
  const { golden, publicSet, sealed } = splitBank(syntheticBank());
  assert.ok(GoldenSetFileSchema.safeParse(golden).success);
  assert.ok(GoldenSetFileSchema.safeParse(publicSet).success);
  assert.ok(GoldenSetFileSchema.safeParse(sealed).success);

  assert.equal(golden.questions.length, 15);
  assert.equal(publicSet.questions.length, 13);
  assert.equal(sealed.questions.length, 2);
  assert.equal(publicSet.questions.some((question) => question.split === "held-out"), false);
  assert.ok(sealed.questions.every((question) => question.split === "held-out"));
  assert.equal(publicSet.counts["held-out"], 0);
  assert.equal(sealed.counts.seed, 0);

  // Every held-out question is one of the non-demo answerable items with the lowest rank.
  const eligible = syntheticBank()
    .questions.filter((question) => question.kind === "answerable" && !question.stratum.startsWith("demo"))
    .sort((a, b) => holdoutRank(a) - holdoutRank(b) || a.id.localeCompare(b.id));
  assert.deepEqual(
    sealed.questions.map((question) => question.id).sort(),
    eligible.slice(0, 2).map((question) => question.id).sort(),
  );
});

test("a bank with no eligible answerable items yields an empty held-out ring", () => {
  const bank = BankSchema.parse({
    schemaVersion: 1,
    id: "tiny",
    description: "Only pinned and non-answerable items.",
    questions: [answerable("demo-only", "demo-test"), noLabel("abstain-only", "abstention", "missing-period")],
  });
  const { golden, sealed } = splitBank(bank);
  assert.equal(golden.counts["held-out"], 0);
  assert.equal(sealed.questions.length, 0);
  assert.equal(golden.counts.seed, 1);
});
