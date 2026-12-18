export type Verdict = "pass" | "L1" | "L2" | "L3";

export interface Prediction {
  verdict: Verdict | "";
  note: string;
}

export interface AttemptSavedState {
  predictions: Record<string, Prediction>;
  confidence: number;
  revealed: boolean;
  lesson: string;
}

export const ATTEMPT_STORAGE_KEY = "evals-workshop:attempt-01:v1";

export interface FindingSeed {
  /** Changes on every click so the form re-applies the same seed. */
  key: number;
  questionId: string;
  trialId?: string;
  layer: "L1" | "L2" | "L3" | "L4" | "L5" | "L6";
  flaw?: string;
  title: string;
  body: string;
  evidence?: string[];
}

export const VERDICT_OPTIONS: { id: Verdict; label: string; hint: string }[] = [
  { id: "pass", label: "Pass", hint: "correct value, source and behavior (L1–L3)" },
  { id: "L1", label: "Fail L1 · value", hint: "wrong value, unit or period, or abstained when it should answer" },
  { id: "L2", label: "Fail L2 · provenance", hint: "right value, but the citation is not the evidence row" },
  { id: "L3", label: "Fail L3 · abstention", hint: "answered a prompt it should refuse or flag" },
];

export function expectedVerdict(layer: string | null): Verdict {
  if (layer === "L1" || layer === "L2" || layer === "L3") return layer;
  return "pass";
}

export function verdictLabel(verdict: Verdict): string {
  if (verdict === "pass") return "Pass";
  if (verdict === "L1") return "Fail L1";
  if (verdict === "L2") return "Fail L2";
  return "Fail L3";
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (Math.abs(value) >= 1_000_000) {
    const millions = value / 1_000_000;
    const shown = Number.isInteger(millions) ? millions.toLocaleString("en-US") : millions.toLocaleString("en-US", { maximumFractionDigits: 1 });
    return `$${shown}M`;
  }
  return `$${value.toLocaleString("en-US")}`;
}

export const REASON_COPY: Record<string, string> = {
  ok: "The expected value, unit, period and evidence citation all match the public label.",
  not_answered: "A public label exists for this question, but the trial abstained.",
  value_mismatch: "The answer's value does not match the label.",
  unit_mismatch: "The answer's unit does not match the label.",
  period_mismatch: "The answer's period does not match the label.",
  citation_mismatch: "The value is right, but the citation is not the filing the evidence row came from.",
  should_abstain: "This prompt should have been declined or flagged with a caveat.",
};
