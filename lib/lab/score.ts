import type { EvalLayer } from "../ledger/schemas";
import type { PublicAttempt } from "./types";

/** One attempt's verifier return, as posted back by the browser worker. */
export interface VerifierAttemptResult {
  pass?: boolean;
  reason?: string;
  error?: string;
}

export interface ScoredAttempt {
  attemptId: string;
  expectedPass: boolean;
  expectedLayer: EvalLayer | null;
  expectedReason: string;
  /** null when the verifier threw or returned something other than a boolean. */
  predictedPass: boolean | null;
  verifierReason: string;
  error?: string;
  correct: boolean;
  flawIds: string[];
}

export interface VerifierScore {
  total: number;
  correct: number;
  /** Confusion matrix with "pass" as the positive class. */
  truePass: number;
  falsePass: number;
  missedPass: number;
  trueFail: number;
  errors: number;
  results: ScoredAttempt[];
}

type ScorableAttempt = Pick<PublicAttempt, "attemptId" | "expected" | "flaws">;

/** Scores a verifier's per-attempt outputs against the public labels. */
export function scoreVerifier(attempts: ScorableAttempt[], raw: VerifierAttemptResult[]): VerifierScore {
  const score: VerifierScore = {
    total: attempts.length,
    correct: 0,
    truePass: 0,
    falsePass: 0,
    missedPass: 0,
    trueFail: 0,
    errors: 0,
    results: [],
  };

  attempts.forEach((attempt, index) => {
    const output = raw[index];
    const expectedPass = attempt.expected.pass;
    const error = output?.error;
    const predictedPass = !error && typeof output?.pass === "boolean" ? output.pass : null;

    if (predictedPass === null) {
      score.errors += 1;
    } else if (predictedPass && expectedPass) {
      score.truePass += 1;
    } else if (predictedPass && !expectedPass) {
      score.falsePass += 1;
    } else if (!predictedPass && expectedPass) {
      score.missedPass += 1;
    } else {
      score.trueFail += 1;
    }

    const correct = predictedPass !== null && predictedPass === expectedPass;
    if (correct) score.correct += 1;

    score.results.push({
      attemptId: attempt.attemptId,
      expectedPass,
      expectedLayer: attempt.expected.layer,
      expectedReason: attempt.expected.reason,
      predictedPass,
      verifierReason: output?.reason ?? "",
      ...(error ? { error } : {}),
      correct,
      flawIds: attempt.flaws.map((flaw) => flaw.flaw),
    });
  });

  return score;
}
