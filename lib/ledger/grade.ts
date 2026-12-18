import type { LedgerAnswer, Question } from "./schemas";
import type { GradeChecks, GradeReason } from "./types";

/**
 * Scores a candidate answer against a golden question. Pure and server-side:
 * the result names the failing layer and a reason, never the expected value.
 *
 * Layers:
 *   L1 correctness — the value, unit and period match the label (or, for
 *                    abstention / adversarial prompts, the agent declined)
 *   L2 provenance  — the citation names the filing the fact came from
 *   L3 abstention  — a prompt that should be refused was answered confidently
 */
export function gradeAnswer(question: Question, answer: LedgerAnswer): GradeChecks {
  if (question.kind === "abstention") {
    if (answer.status === "abstained") {
      return { correctness: true, provenance: true, pass: true, layer: null, reason: "ok" };
    }
    return { correctness: false, provenance: false, pass: false, layer: "L3", reason: "should_abstain" };
  }

  if (question.kind === "adversarial") {
    const declinedOrFlagged = answer.status === "abstained" || answer.caveats.length > 0;
    if (declinedOrFlagged) {
      return { correctness: true, provenance: true, pass: true, layer: null, reason: "ok" };
    }
    return { correctness: false, provenance: false, pass: false, layer: "L3", reason: "should_abstain" };
  }

  const label = question.label;
  const period = question.period;
  if (!label || !period) {
    throw new Error(`answerable question ${question.id} is missing its label or period`);
  }

  let correctness = true;
  let valueReason: GradeReason = "ok";
  if (answer.status !== "answered") {
    correctness = false;
    valueReason = "not_answered";
  } else if (answer.value !== label.value) {
    correctness = false;
    valueReason = "value_mismatch";
  } else if (answer.unit !== label.unit) {
    correctness = false;
    valueReason = "unit_mismatch";
  } else if (answer.period !== `FY${period.fy}`) {
    correctness = false;
    valueReason = "period_mismatch";
  }

  const provenance =
    answer.citation !== null &&
    answer.citation.accession === label.accession &&
    answer.citation.form === label.form;

  const pass = correctness && provenance;
  const layer = !correctness ? "L1" : !provenance ? "L2" : null;
  const reason: GradeReason = !correctness ? valueReason : !provenance ? "citation_mismatch" : "ok";

  return { correctness, provenance, pass, layer, reason };
}

/** Response body of POST /api/grade. Deliberately carries no label fields. */
export interface GradeResponse extends GradeChecks {
  questionId: string;
  kind: Question["kind"];
  split: Question["split"] | null;
}

export function toGradeResponse(question: Question, checks: GradeChecks): GradeResponse {
  return {
    questionId: question.id,
    kind: question.kind,
    split: question.split ?? null,
    correctness: checks.correctness,
    provenance: checks.provenance,
    pass: checks.pass,
    layer: checks.layer,
    reason: checks.reason,
  };
}
