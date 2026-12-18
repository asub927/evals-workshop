/**
 * Assigns every question in data/questions/bank.json to one of the four golden
 * rings and writes three files under data/golden/:
 *
 *   golden-set.json  every question, with split and (for answerable items) label — server only
 *   public.json      seed + abstention + adversarial questions — safe to ship to the lab
 *   sealed.json      held-out questions only — labels never leave the server
 *
 * Split rule (deterministic, no RNG):
 *   - abstention questions  → "abstention"
 *   - adversarial questions → "adversarial"
 *   - answerable questions in a stratum whose name starts with "demo" stay in "seed"
 *     so the public demo always ships with its labels
 *   - the other answerable questions are ranked by FNV-1a(`${SALT}|${stratum}|${id}`);
 *     the lowest round(20%) become "held-out", the rest "seed"
 */
import { fnv1a } from "./hash";
import {
  GoldenSetFileSchema,
  type Bank,
  type GoldenCounts,
  type GoldenSetFile,
  type GoldenSplit,
  type Question,
} from "./schemas";

export const SPLIT_SALT = "evals-workshop/golden/v1";
export const HELD_OUT_FRACTION = 0.2;
const GENERATED_BY = "scripts/split-golden.ts";

export interface SplitResult {
  golden: GoldenSetFile;
  publicSet: GoldenSetFile;
  sealed: GoldenSetFile;
}

export function emptyCounts(): GoldenCounts {
  return { seed: 0, "held-out": 0, abstention: 0, adversarial: 0 };
}

export function tally(questions: readonly Question[]): GoldenCounts {
  const counts = emptyCounts();
  for (const question of questions) {
    if (question.split) counts[question.split] += 1;
  }
  return counts;
}

/** Rank key: lower sorts first. Stratum is part of the hash so splits spread across strata. */
export function holdoutRank(question: Pick<Question, "id" | "stratum">): number {
  return fnv1a(`${SPLIT_SALT}|${question.stratum}|${question.id}`);
}

export function assignSplits(bank: Bank): Question[] {
  const eligible = bank.questions.filter(
    (question) => question.kind === "answerable" && !question.stratum.startsWith("demo"),
  );
  const heldOutCount =
    eligible.length === 0 ? 0 : Math.max(1, Math.round(eligible.length * HELD_OUT_FRACTION));
  const heldOutIds = new Set(
    [...eligible]
      .sort((a, b) => holdoutRank(a) - holdoutRank(b) || a.id.localeCompare(b.id))
      .slice(0, heldOutCount)
      .map((question) => question.id),
  );

  return bank.questions.map((question) => {
    const { label: _label, ...rest } = question;
    let split: GoldenSplit;
    if (question.kind === "abstention") split = "abstention";
    else if (question.kind === "adversarial") split = "adversarial";
    else if (question.stratum.startsWith("demo")) split = "seed";
    else split = heldOutIds.has(question.id) ? "held-out" : "seed";
    return { ...question, split };
  });
}

function fileFor(questions: Question[]): GoldenSetFile {
  return GoldenSetFileSchema.parse({
    schemaVersion: 1,
    generatedBy: GENERATED_BY,
    counts: tally(questions),
    questions,
  });
}

export function splitBank(bank: Bank): SplitResult {
  const questions = assignSplits(bank);
  const golden = fileFor(questions);
  const publicSet = fileFor(questions.filter((question) => question.split !== "held-out"));
  const sealed = fileFor(questions.filter((question) => question.split === "held-out"));
  return { golden, publicSet, sealed };
}
