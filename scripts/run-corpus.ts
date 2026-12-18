/**
 * Corpus runner scaffold (Phase 0).
 *
 * Runs golden-set questions against one environment, a configurable number of
 * trials each, and writes data/runs/<name>/trials.jsonl + spans.jsonl. Phase 2
 * grows this into the 60 seed questions × 3 configs × 3 trials = 540-trial
 * corpus (see README, "Corpus").
 *
 * Usage:
 *   pnpm corpus -- --env demo-3-flaws --questions all --trials 1 --out data/runs/scaffold
 *   pnpm corpus -- --env demo-3-flaws --questions apple-fy2023-revenue,apple-fy2023-rd
 */
import path from "node:path";
import { loadEnvironment } from "../lib/ledger/environment";
import { loadGoldenSet } from "../lib/ledger/golden";
import { writeJsonl } from "../lib/ledger/jsonl";
import { runTrial } from "../lib/ledger/runner";
import { GOLDEN_SPLITS, type Question } from "../lib/ledger/schemas";

function argValue(args: string[], flag: string, fallback?: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (!value) throw new Error(`missing value for ${flag}`);
  return value;
}

function selectQuestions(all: Question[], selector: string): Question[] {
  if (selector === "all") return all;
  if ((GOLDEN_SPLITS as readonly string[]).includes(selector)) {
    return all.filter((question) => question.split === selector);
  }
  const ids = selector.split(",").map((id) => id.trim()).filter(Boolean);
  const unknown = ids.filter((id) => !all.some((question) => question.id === id));
  if (unknown.length > 0) throw new Error(`unknown question id(s): ${unknown.join(", ")}`);
  return ids.map((id) => all.find((question) => question.id === id) as Question);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const envId = argValue(args, "--env", "demo-3-flaws") as string;
  const selector = argValue(args, "--questions", "all") as string;
  const trialCount = Number(argValue(args, "--trials", "1"));
  const outDir = path.resolve(argValue(args, "--out", path.join("data", "runs", envId)) as string);
  if (!Number.isInteger(trialCount) || trialCount < 1 || trialCount > 10) {
    throw new Error("--trials must be an integer between 1 and 10");
  }

  const env = await loadEnvironment(envId);
  const golden = await loadGoldenSet();
  const questions = selectQuestions(golden.questions, selector);
  if (questions.length === 0) throw new Error(`no questions matched "${selector}"`);

  const trials = [];
  const spans = [];
  for (const question of questions) {
    for (let trialIndex = 0; trialIndex < trialCount; trialIndex += 1) {
      const result = await runTrial({ env, question, trialIndex });
      trials.push(result.record);
      spans.push(...result.spans);
    }
  }

  await writeJsonl(path.join(outDir, "trials.jsonl"), trials);
  await writeJsonl(path.join(outDir, "spans.jsonl"), spans);

  const passed = trials.filter((trial) => trial.checks.pass).length;
  const layers = new Map<string, number>();
  const flaws = new Map<string, number>();
  for (const trial of trials) {
    if (trial.checks.layer) layers.set(trial.checks.layer, (layers.get(trial.checks.layer) ?? 0) + 1);
    for (const flaw of trial.flaws) flaws.set(flaw.flaw, (flaws.get(flaw.flaw) ?? 0) + 1);
  }
  console.log(
    `corpus scaffold · env ${env.id} · ${questions.length} questions × ${trialCount} trial(s) = ${trials.length} trials`,
  );
  console.log(`  pass ${passed}/${trials.length} · fail by layer ${[...layers].map(([l, n]) => `${l}×${n}`).join(" ") || "none"}`);
  console.log(`  flaws ${[...flaws].map(([f, n]) => `${f}×${n}`).join(" ") || "none"}`);
  console.log(`  spans ${spans.length} → ${path.relative(process.cwd(), outDir)}/{trials,spans}.jsonl`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
