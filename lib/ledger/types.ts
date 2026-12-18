import type { EvalLayer, LedgerAnswer } from "./schemas";

/* -------------------------------------------------------------------------- */
/*  Traces                                                                     */
/* -------------------------------------------------------------------------- */

export interface SpanEventRecord {
  name: string;
  time: string;
  attributes?: Record<string, unknown>;
}

export interface SpanRecord {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: number;
  startTime: string;
  endTime: string;
  durationMs: number;
  status: { code: "UNSET" | "OK" | "ERROR"; message?: string };
  attributes: Record<string, unknown>;
  events: SpanEventRecord[];
  resource: Record<string, unknown>;
}

/* -------------------------------------------------------------------------- */
/*  Flaw signatures                                                            */
/* -------------------------------------------------------------------------- */

export type FlawId =
  | "retry-storm"
  | "silent-fallback"
  | "citation-drift"
  // The remaining nine seeded flaws land in Phase 2; keep the union open for now.
  | (string & {});

export interface FlawDetection {
  flaw: FlawId;
  layer: EvalLayer;
  evidenceSpanIds: string[];
  summary: string;
}

/* -------------------------------------------------------------------------- */
/*  Grading                                                                    */
/* -------------------------------------------------------------------------- */

export type GradeReason =
  | "ok"
  | "not_answered"
  | "value_mismatch"
  | "unit_mismatch"
  | "period_mismatch"
  | "citation_mismatch"
  | "should_abstain";

export interface GradeChecks {
  /** L1 — is the value right (or, for abstention prompts, did it decline)? */
  correctness: boolean;
  /** L2 — does the citation name the filing the evidence came from? */
  provenance: boolean;
  /** Both checks together. */
  pass: boolean;
  /** First failing layer, or null when the trial passes. */
  layer: EvalLayer | null;
  reason: GradeReason;
}

/* -------------------------------------------------------------------------- */
/*  Trials                                                                     */
/* -------------------------------------------------------------------------- */

export interface TrialFlaw extends FlawDetection {
  id: FlawId;
}

export interface TrialUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface TrialRecord {
  trialId: string;
  traceId: string;
  configId: string;
  questionId: string;
  trialIndex: number;
  envId: string;
  mode: "replay" | "live";
  modelId: string;
  startedAt: string;
  durationMs: number;
  answer: LedgerAnswer;
  steps: number;
  usage: TrialUsage;
  checks: GradeChecks;
  flaws: TrialFlaw[];
  spanCount: number;
  fetchAttempts: number;
}

export const LEDGER_ANSWER_DEFAULTS: Pick<LedgerAnswer, "caveats"> = { caveats: [] };
