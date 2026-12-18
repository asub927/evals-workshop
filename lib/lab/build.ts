import { DEMO_ENV_ID, DEMO_QUESTION_IDS } from "../ledger/demo";
import { loadEnvironment } from "../ledger/environment";
import { loadGoldenSet } from "../ledger/golden";
import { runTrial } from "../ledger/runner";
import type { PublicAttempt, PublicLab } from "./types";

/**
 * Builds the browser lab's public attempt set: every seed, abstention and
 * adversarial question in the golden set, replayed once against demo-3-flaws
 * with the deterministic model. Held-out questions are filtered out before any
 * trial runs, so their prompts, labels and traces cannot leak into the lab.
 */
export async function buildPublicLab(): Promise<PublicLab> {
  const env = await loadEnvironment(DEMO_ENV_ID);
  const golden = await loadGoldenSet();
  const publicQuestions = golden.questions.filter((question) => question.split !== "held-out");

  const attempts: PublicAttempt[] = [];
  for (const question of publicQuestions) {
    const result = await runTrial({ env, question, trialIndex: 0 });
    const { record } = result;
    attempts.push({
      attemptId: question.id,
      trialId: record.trialId,
      traceId: record.traceId,
      question,
      answer: record.answer,
      spans: result.spans,
      expected: record.checks,
      flaws: record.flaws.map(({ flaw, layer, summary, evidenceSpanIds }) => ({
        flaw,
        layer,
        summary,
        evidenceSpanIds,
      })),
      fetchAttempts: record.fetchAttempts,
      steps: record.steps,
      usage: record.usage,
    });
  }

  const passed = attempts.filter((attempt) => attempt.expected.pass).length;
  return {
    schemaVersion: 1,
    envId: env.id,
    demoQuestionIds: [...DEMO_QUESTION_IDS],
    counts: { attempts: attempts.length, pass: passed, fail: attempts.length - passed },
    attempts,
  };
}

export { toVerifierInput } from "./public";
