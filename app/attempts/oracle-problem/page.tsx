import type { Metadata } from "next";
import Link from "next/link";
import { AttemptLab } from "../../../components/attempt/AttemptLab";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";

export const metadata: Metadata = {
  title: "Attempt 01 · The Oracle Problem, Again · evals-workshop",
  description:
    "Three confident Ledger answers, one passing grade. Predict the verdicts, inspect the spans, write a verifier, and file a finding.",
};

export default function OracleProblemAttemptPage() {
  return (
    <main className="wrap">
      <SiteHeader current="attempt" />

      <section className="attempt-hero">
        <span className="label">Attempt 01 · Essay 01 · ~30 minutes · no install</span>
        <h1>The Oracle Problem, Again — attempt</h1>
        <p>
          You are the reviewer. Ledger gave three confident, cited answers to three Apple FY2023 questions. Only one
          passes the grader. Before anything is revealed, commit to a verdict for each. Then inspect the spans, write a
          verifier over every public recorded attempt, and turn a flaw into a finding someone can reproduce.
        </p>
        <ol className="verbs" aria-label="Attempt stages">
          <li>1 · Predict</li>
          <li>2 · Inspect</li>
          <li>3 · Verify</li>
          <li>4 · File</li>
        </ol>
        <p className="hint" style={{ marginTop: 14 }}>
          Read the essay first: <Link href="/essays/oracle-problem">The Oracle Problem, Again</Link>. Everything here
          runs in the tab except the last POST to the findings board.
        </p>
      </section>

      <AttemptLab />

      <SiteFooter />
    </main>
  );
}
