import type { LedgerAnswer, Question } from "../ledger/schemas";
import type { FlawDetection, GradeChecks, SpanRecord, TrialUsage } from "../ledger/types";

/**
 * One recorded attempt in the public lab, produced by replaying a public
 * question against demo-3-flaws. Held-out questions never appear here: their
 * labels stay server-side and are graded only by POST /api/grade.
 */
export interface PublicAttempt {
  attemptId: string;
  trialId: string;
  traceId: string;
  question: Question;
  answer: LedgerAnswer;
  spans: SpanRecord[];
  /** Public label-derived verdict (L1–L3), used to score a learner's verifier. */
  expected: GradeChecks;
  /** Flaw signatures detected from factual span attributes, not used by grading. */
  flaws: FlawDetection[];
  fetchAttempts: number;
  steps: number;
  usage: TrialUsage;
}

export interface PublicLab {
  schemaVersion: 1;
  envId: string;
  demoQuestionIds: string[];
  counts: { attempts: number; pass: number; fail: number };
  attempts: PublicAttempt[];
}

/** The subset a learner's verifier sees: public question + answer + trace, never the verdict. */
export interface VerifierInput {
  attemptId: string;
  trialId: string;
  question: Question;
  answer: LedgerAnswer;
  spans: SpanRecord[];
}

export interface VerifierOutput {
  pass: boolean;
  reason?: string;
}
