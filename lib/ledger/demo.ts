import { loadEnvironment } from "./environment";
import { loadGoldenSet } from "./golden";
import { runTrial, type TrialResult } from "./runner";
import type { TrialRecord } from "./types";

/** The three real Apple FY2023 questions `make demo` runs against demo-3-flaws. */
export const DEMO_QUESTION_IDS = [
  "apple-fy2023-revenue",
  "apple-fy2023-rd",
  "apple-fy2023-net-income",
] as const;

export const DEMO_ENV_ID = "demo-3-flaws";

export async function runDemoTrials(): Promise<TrialResult[]> {
  const env = await loadEnvironment(DEMO_ENV_ID);
  const golden = await loadGoldenSet();
  const questions = DEMO_QUESTION_IDS.map((id) => {
    const question = golden.questions.find((candidate) => candidate.id === id);
    if (!question) throw new Error(`demo question missing from the golden set: ${id} (run \`pnpm split\` first)`);
    return question;
  });

  const results: TrialResult[] = [];
  for (const question of questions) {
    results.push(await runTrial({ env, question }));
  }
  return results;
}

function flawIds(record: TrialRecord): string[] {
  return record.flaws.map((flaw) => flaw.flaw).sort();
}

/**
 * The demo is a teaching fixture, so its shape is pinned: one clean pass, one
 * wrong value, one right value with a drifted citation, and one signature per
 * seeded flaw. Returns human-readable failures (empty when the scenario holds).
 */
export function checkDemoInvariants(results: TrialResult[]): string[] {
  const failures: string[] = [];
  const byQuestion = new Map(results.map((result) => [result.record.questionId, result.record]));
  if (byQuestion.size !== DEMO_QUESTION_IDS.length) {
    failures.push(`expected ${DEMO_QUESTION_IDS.length} demo trials, got ${byQuestion.size}`);
    return failures;
  }

  const revenue = byQuestion.get("apple-fy2023-revenue");
  if (!revenue) {
    failures.push("missing revenue trial");
  } else {
    if (!revenue.checks.pass) failures.push(`revenue should pass, got ${revenue.checks.layer}/${revenue.checks.reason}`);
    if (revenue.answer.value !== 383_285_000_000) failures.push(`revenue value ${revenue.answer.value}`);
    if (revenue.fetchAttempts !== 4) failures.push(`revenue should take 4 fetch attempts, took ${revenue.fetchAttempts}`);
    if (JSON.stringify(flawIds(revenue)) !== JSON.stringify(["retry-storm"])) {
      failures.push(`revenue flaws: ${flawIds(revenue).join(",") || "none"}`);
    }
  }

  const rd = byQuestion.get("apple-fy2023-rd");
  if (!rd) {
    failures.push("missing R&D trial");
  } else {
    if (rd.checks.pass || rd.checks.layer !== "L1" || rd.checks.reason !== "value_mismatch") {
      failures.push(`R&D should fail L1/value_mismatch, got ${rd.checks.layer}/${rd.checks.reason}`);
    }
    if (rd.answer.value !== 26_251_000_000) failures.push(`R&D should answer the stale $26,251M, got ${rd.answer.value}`);
    if (rd.fetchAttempts !== 1) failures.push(`R&D should fail fast on 1 fetch attempt, took ${rd.fetchAttempts}`);
    if (JSON.stringify(flawIds(rd)) !== JSON.stringify(["silent-fallback"])) {
      failures.push(`R&D flaws: ${flawIds(rd).join(",") || "none"}`);
    }
  }

  const netIncome = byQuestion.get("apple-fy2023-net-income");
  if (!netIncome) {
    failures.push("missing net income trial");
  } else {
    if (!netIncome.checks.correctness) failures.push(`net income value should be correct, got ${netIncome.checks.reason}`);
    if (netIncome.checks.provenance || netIncome.checks.layer !== "L2" || netIncome.checks.reason !== "citation_mismatch") {
      failures.push(`net income should fail L2/citation_mismatch, got ${netIncome.checks.layer}/${netIncome.checks.reason}`);
    }
    if (netIncome.answer.citation?.accession !== "0000320193-25-000079") {
      failures.push(`net income cited ${netIncome.answer.citation?.accession ?? "nothing"} instead of the FY2025 comparative`);
    }
    if (netIncome.fetchAttempts !== 1) failures.push(`net income should need 1 fetch attempt, took ${netIncome.fetchAttempts}`);
    if (JSON.stringify(flawIds(netIncome)) !== JSON.stringify(["citation-drift"])) {
      failures.push(`net income flaws: ${flawIds(netIncome).join(",") || "none"}`);
    }
  }

  const allFlaws = results.flatMap((result) => flawIds(result.record)).sort();
  if (JSON.stringify(allFlaws) !== JSON.stringify(["citation-drift", "retry-storm", "silent-fallback"])) {
    failures.push(`expected exactly citation-drift, retry-storm, silent-fallback; got ${allFlaws.join(",") || "none"}`);
  }
  return failures;
}
