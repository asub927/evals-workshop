import type { PublicAttempt, VerifierInput } from "./types";

/**
 * Strips the grader's verdict and flaw detections before an attempt is handed
 * to a learner's verifier. The verifier sees the public question, answer and
 * raw spans only.
 */
export function toVerifierInput(attempt: PublicAttempt): VerifierInput {
  return {
    attemptId: attempt.attemptId,
    trialId: attempt.trialId,
    question: attempt.question,
    answer: attempt.answer,
    spans: attempt.spans,
  };
}
