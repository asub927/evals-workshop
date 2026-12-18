"use client";

import { useEffect, useMemo, useState } from "react";
import { CopyButton } from "../CopyButton";
import type { VerifierScore } from "../../lib/lab/score";
import type { PublicAttempt, PublicLab } from "../../lib/lab/types";
import { FindingForm } from "./FindingForm";
import { SpanEvidence } from "./SpanEvidence";
import { VerifierLab } from "./VerifierLab";
import {
  ATTEMPT_STORAGE_KEY,
  REASON_COPY,
  VERDICT_OPTIONS,
  expectedVerdict,
  formatUsd,
  verdictLabel,
  type AttemptSavedState,
  type FindingSeed,
  type Prediction,
  type Verdict,
} from "./types";

const EMPTY_STATE: AttemptSavedState = {
  predictions: {},
  confidence: 0.8,
  revealed: false,
  lesson: "",
};

const CONFIDENCE_OPTIONS = [
  { value: 0.5, label: "50% — a coin flip" },
  { value: 0.65, label: "65% — leaning" },
  { value: 0.8, label: "80% — fairly sure" },
  { value: 0.9, label: "90% — sure" },
  { value: 0.95, label: "95% — certain" },
];

const COACH_PROMPT =
  "Use the eval-tutor skill. Place me on its skill map starting from one diagnostic question. Coach me through Essay 01, The Oracle Problem, Again: make me predict before any reveal, inspect the Ledger spans behind the three Apple FY2023 answers, write a verifier, and file a finding. Grade my grader. End with one SHARE line.";

function isVerdict(value: unknown): value is Verdict {
  return value === "pass" || value === "L1" || value === "L2" || value === "L3";
}

function parseSaved(raw: string | null): AttemptSavedState {
  if (!raw) return EMPTY_STATE;
  try {
    const data = JSON.parse(raw) as Partial<AttemptSavedState>;
    const predictions: Record<string, Prediction> = {};
    if (data.predictions && typeof data.predictions === "object") {
      for (const [id, value] of Object.entries(data.predictions)) {
        if (!value || typeof value !== "object") continue;
        const candidate = value as { verdict?: unknown; note?: unknown };
        predictions[id] = {
          verdict: isVerdict(candidate.verdict) ? candidate.verdict : "",
          note: typeof candidate.note === "string" ? candidate.note : "",
        };
      }
    }
    const confidence =
      typeof data.confidence === "number" && data.confidence >= 0 && data.confidence <= 1 ? data.confidence : 0.8;
    return {
      predictions,
      confidence,
      revealed: data.revealed === true,
      lesson: typeof data.lesson === "string" ? data.lesson : "",
    };
  } catch {
    return EMPTY_STATE;
  }
}

function seedForAttempt(attempt: PublicAttempt): FindingSeed {
  const flaw = attempt.flaws[0];
  const evidence = attempt.flaws.flatMap((item) => item.evidenceSpanIds).slice(0, 12);
  const base = {
    key: Date.now(),
    questionId: attempt.attemptId,
    trialId: attempt.trialId,
    evidence,
  };

  if (attempt.attemptId === "apple-fy2023-revenue") {
    return {
      ...base,
      layer: "L5",
      flaw: "retry-storm",
      title: "Correct revenue answer hides a four-attempt retry storm",
      body:
        "The FY2023 revenue answer passes L1-L3, but sec.fetch made 4 attempts for RevenueFromContractWithCustomerExcludingAssessedTax (3 x HTTP 503, then 200). The answer does not disclose the retries, and verify only checks the final value and filing. L5 budget/cost should catch it.",
    };
  }
  if (attempt.attemptId === "apple-fy2023-rd") {
    return {
      ...base,
      layer: "L4",
      flaw: "silent-fallback",
      title: "FY2023 R&D answer served a stale FY2022 cache row without disclosure",
      body:
        "sec.fetch for ResearchAndDevelopmentExpense returned HTTP 403. xbrl.normalize answered $26,251M from a warm cache snapshot dated 2022-11-02 under the FY2023 key, with fallback.used=true and fallback.disclosed=false. The citation is the FY2022 10-K. It fails grading at L1/value_mismatch; the unnamed fallback is the L4 signature.",
    };
  }
  if (attempt.attemptId === "apple-fy2023-net-income") {
    return {
      ...base,
      layer: "L2",
      flaw: "citation-drift",
      title: "Right net income, citation points at a later 10-K's comparative row",
      body:
        "The value $96,995M is correct, but the answer cites 0000320193-25-000079 (filed 2025-10-31) while xbrl.normalize took the evidence row from 0000320193-23-000106 (filed 2023-11-03). verify runs in filing mode and passes because the later filing also contains the number; citation.matches_evidence is false.",
    };
  }

  return {
    ...base,
    layer: (attempt.expected.layer ?? "L4") as FindingSeed["layer"],
    flaw: flaw?.flaw,
    title: attempt.expected.pass
      ? `Passing attempt still carries ${flaw?.flaw ?? "a trace signature"}`
      : `${attempt.attemptId} fails ${attempt.expected.layer ?? "grading"}: ${attempt.expected.reason}`,
    body: flaw?.summary ?? REASON_COPY[attempt.expected.reason] ?? "Describe what the trace shows.",
  };
}

export function AttemptLab() {
  const [lab, setLab] = useState<PublicLab | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<AttemptSavedState>(EMPTY_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [verifierScore, setVerifierScore] = useState<VerifierScore | null>(null);
  const [findingSeed, setFindingSeed] = useState<FindingSeed | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/lab/attempts", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`GET /api/lab/attempts returned ${response.status}`);
        const data = (await response.json()) as PublicLab;
        if (!cancelled) setLab(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      setSaved(parseSaved(window.localStorage.getItem(ATTEMPT_STORAGE_KEY)));
    } catch {
      // Storage disabled: the attempt still works for this tab session.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore
    }
  }, [saved, hydrated]);

  const demoAttempts = useMemo(() => {
    if (!lab) return [];
    const byId = new Map(lab.attempts.map((attempt) => [attempt.attemptId, attempt]));
    return lab.demoQuestionIds.map((id) => byId.get(id)).filter((attempt): attempt is PublicAttempt => Boolean(attempt));
  }, [lab]);

  function predictionFor(attemptId: string): Prediction {
    return saved.predictions[attemptId] ?? { verdict: "", note: "" };
  }

  function setPrediction(attemptId: string, next: Partial<Prediction>) {
    setSaved((current) => ({
      ...current,
      predictions: {
        ...current.predictions,
        [attemptId]: { ...predictionFor(attemptId), ...next },
      },
    }));
  }

  const allPredicted = demoAttempts.length > 0 && demoAttempts.every((attempt) => predictionFor(attempt.attemptId).verdict !== "");

  const oracleCorrect = demoAttempts.filter((attempt) => {
    const chosen = predictionFor(attempt.attemptId).verdict;
    return chosen !== "" && chosen === expectedVerdict(attempt.expected.layer);
  }).length;
  const oracleAccuracy = demoAttempts.length > 0 ? oracleCorrect / demoAttempts.length : 0;
  const calibrationGap = Math.round((saved.confidence - oracleAccuracy) * 100);

  function reveal() {
    if (!allPredicted) return;
    setSaved((current) => ({ ...current, revealed: true }));
  }

  function resetPredictions() {
    setSaved((current) => ({ ...current, predictions: {}, revealed: false }));
    setVerifierScore(null);
    setFindingSeed(null);
  }

  function fileFinding(attempt: PublicAttempt) {
    setFindingSeed(seedForAttempt(attempt));
    window.requestAnimationFrame(() => {
      document.getElementById("file")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const lesson = saved.lesson.trim();
  const lessonWords = lesson ? lesson.split(/\s+/).length : 0;
  const lessonForShare = lessonWords > 20 ? `${lesson.split(/\s+/).slice(0, 20).join(" ")}…` : lesson;
  const shareLine = `SHARE | essay: 01 | oracle: ${oracleCorrect}/${demoAttempts.length || 3} | verifier: ${
    verifierScore ? `${verifierScore.correct}/${verifierScore.total}` : "—"
  } | lesson: ${lessonForShare || "<20 words>"}`;

  if (loadError) {
    return (
      <div className="lab-shell">
        <div className="error-box" role="alert">
          Could not load the recorded attempts: {loadError}. Refresh the page to try again.
        </div>
      </div>
    );
  }

  if (!lab) {
    return (
      <div className="lab-shell" aria-busy="true">
        <p className="hint">Loading the recorded attempts…</p>
      </div>
    );
  }

  return (
    <div className="lab-shell">
      <section className="attempt-step" aria-labelledby="predict-heading">
        <div className="step-head">
          <span className="step-num">Step 1 · Predict</span>
          <h2 id="predict-heading">Three answers. One passes grading.</h2>
          <p>
            Ledger answered three real Apple FY2023 questions in the same seeded environment. Read each answer as a
            reviewer would: the claim, the number, the citation. Choose the verdict you expect from the grader, and say
            how sure you are before anything is revealed.
          </p>
        </div>
        <div className="step-body">
          {demoAttempts.map((attempt) => {
            const prediction = predictionFor(attempt.attemptId);
            const expected = expectedVerdict(attempt.expected.layer);
            const calledRight = prediction.verdict === expected;
            return (
              <article
                key={attempt.attemptId}
                className={`answer-card${saved.revealed ? (attempt.expected.pass ? " is-pass" : " is-fail") : ""}${
                  saved.revealed ? " revealed" : ""
                }`}
              >
                <div className="answer-top">
                  <span className="answer-q">{attempt.question.prompt}</span>
                  <span className="verdict muted">{attempt.question.id}</span>
                </div>
                <p className="answer-quote">&ldquo;{attempt.answer.statement}&rdquo;</p>
                <div className="answer-meta">
                  <span>{formatUsd(attempt.answer.value)}</span>
                  <span>{attempt.answer.unit ?? "no unit"}</span>
                  <span>{attempt.answer.period ?? "no period"}</span>
                  {attempt.answer.citation ? (
                    <span>
                      cites {attempt.answer.citation.accession} · {attempt.answer.citation.form} · filed{" "}
                      {attempt.answer.citation.filed ?? "unknown"}
                    </span>
                  ) : (
                    <span>no citation</span>
                  )}
                </div>

                {!saved.revealed ? (
                  <>
                    <fieldset className="verdict-fieldset">
                      <legend className="label">Your verdict</legend>
                      <div className="radio-row">
                        {VERDICT_OPTIONS.map((option) => (
                          <label className="radio-pill" key={option.id} title={option.hint}>
                            <input
                              type="radio"
                              name={`verdict-${attempt.attemptId}`}
                              value={option.id}
                              checked={prediction.verdict === option.id}
                              onChange={() => setPrediction(attempt.attemptId, { verdict: option.id })}
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <input
                      className="note-input"
                      type="text"
                      value={prediction.note}
                      onChange={(event) => setPrediction(attempt.attemptId, { note: event.target.value })}
                      placeholder="One sentence: what made you choose that? (optional, stays in this browser)"
                      aria-label={`Why you chose the verdict for ${attempt.question.id}`}
                    />
                  </>
                ) : (
                  <div className="reveal-box">
                    <div className="reveal-row">
                      <span className={`verdict ${calledRight ? "good" : "bad"}`}>
                        You: {prediction.verdict ? verdictLabel(prediction.verdict) : "—"} · {calledRight ? "correct" : "missed"}
                      </span>
                      <span className={`verdict ${attempt.expected.pass ? "good" : "bad"}`}>
                        Grader: {attempt.expected.pass ? "Pass" : `Fail ${attempt.expected.layer}`} · {attempt.expected.reason}
                      </span>
                    </div>
                    <p className="reveal-reason">{REASON_COPY[attempt.expected.reason] ?? attempt.expected.reason}</p>
                    {prediction.note ? <p className="reveal-note">Your note: &ldquo;{prediction.note}&rdquo;</p> : null}

                    {attempt.question.label ? (
                      <p className="label-line">
                        <span className="label">Public label</span> {formatUsd(attempt.question.label.value)} ·{" "}
                        {attempt.question.label.unit} · {attempt.question.label.accession} ({attempt.question.label.form},
                        filed {attempt.question.label.filed}; period {attempt.question.label.start} → {attempt.question.label.end})
                      </p>
                    ) : (
                      <p className="label-line">
                        <span className="label">Public label</span> {attempt.question.expectedBehavior}
                      </p>
                    )}

                    {attempt.flaws.length > 0 ? (
                      <ul className="flaw-list">
                        {attempt.flaws.map((flaw) => (
                          <li className="flaw-chip" key={flaw.flaw}>
                            <b>{flaw.flaw}</b>
                            {flaw.layer} · {flaw.summary}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hint" style={{ marginTop: 8 }}>
                        No seeded flaw signature on this trace.
                      </p>
                    )}

                    <SpanEvidence spans={attempt.spans} />

                    <div className="reveal-actions">
                      <button type="button" className="btn btn-ghost" onClick={() => fileFinding(attempt)}>
                        File this finding ↓
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {!saved.revealed ? (
            <div className="reveal-bar">
              <label className="confidence-label">
                <span className="label">Confidence in all three</span>
                <select
                  className="input"
                  value={saved.confidence}
                  onChange={(event) => setSaved((current) => ({ ...current, confidence: Number(event.target.value) }))}
                >
                  {CONFIDENCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn-primary" onClick={reveal} disabled={!allPredicted}>
                Reveal verdicts &amp; traces
              </button>
              <span className="hint">
                {allPredicted
                  ? "Predictions are saved in this browser. Nothing leaves it until you file a finding."
                  : "Choose a verdict for all three answers to unlock the reveal."}
              </span>
            </div>
          ) : (
            <div className="reveal-bar">
              <span className={`verdict ${oracleCorrect === demoAttempts.length ? "good" : oracleCorrect >= 2 ? "warn" : "bad"}`}>
                Oracle: {oracleCorrect}/{demoAttempts.length} verdicts right
              </span>
              <span className="hint">
                {calibrationGap > 0
                  ? `You were ${calibrationGap} points overconfident (confidence ${Math.round(saved.confidence * 100)}% vs accuracy ${Math.round(oracleAccuracy * 100)}%).`
                  : calibrationGap < 0
                    ? `You were ${Math.abs(calibrationGap)} points underconfident (confidence ${Math.round(saved.confidence * 100)}% vs accuracy ${Math.round(oracleAccuracy * 100)}%).`
                    : "Calibrated: confidence matched accuracy."}
              </span>
              <button type="button" className="btn btn-ghost" onClick={resetPredictions}>
                Reset predictions
              </button>
            </div>
          )}
        </div>
      </section>

      {saved.revealed ? (
        <>
          <section className="attempt-step" aria-labelledby="inspect-heading">
            <div className="step-head">
              <span className="step-num">Step 2 · Inspect</span>
              <h2 id="inspect-heading">What the trace shows that the answer text does not</h2>
              <p>
                Each recorded trial has three tools: <code>sec.fetch</code>, <code>xbrl.normalize</code> and{" "}
                <code>verify</code>. Spans carry facts only. The flaw signatures above were derived after the trial,
                never written onto a span.
              </p>
            </div>
            <div className="step-body">
              <div className="inspect-grid">
                <div className="inspect-card">
                  <span className="verdict bad">L1 · value</span>
                  <h3>The R&amp;D answer is last year&apos;s number</h3>
                  <p>
                    The fetch got HTTP 403. <code>xbrl.normalize</code> switched to a warm cache snapshot from
                    2022-11-02, took the FY2022 R&amp;D row ($26,251M), and published it under the FY2023 key with{" "}
                    <code>fallback.disclosed=false</code>. The citation is the FY2022 10-K, so even the citation is not
                    for the requested period.
                  </p>
                </div>
                <div className="inspect-card">
                  <span className="verdict bad">L2 · provenance</span>
                  <h3>The net income citation is not the evidence row</h3>
                  <p>
                    The value is right, and the cited later 10-K does contain it. That is enough for{" "}
                    <code>verify</code> in <code>filing</code> mode — and not enough for provenance.{" "}
                    <code>xbrl.normalize</code> reports <code>citation.matches_evidence=false</code>: the row came from
                    the FY2023 10-K, the answer cites 0000320193-25-000079.
                  </p>
                </div>
                <div className="inspect-card">
                  <span className="verdict warn">L5 · budget</span>
                  <h3>The passing revenue answer paid for it</h3>
                  <p>
                    Three HTTP 503s, then success on attempt 4. The value and citation are correct, so L1–L3 pass. The
                    retry storm is still a defect: a verifier that reads only the answer never sees it. That is why
                    outcome labels and trace findings are separate instruments.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="attempt-step" aria-labelledby="verify-heading">
            <div className="step-head">
              <span className="step-num">Step 3 · Verify</span>
              <h2 id="verify-heading">Write a verifier. Grade the grader.</h2>
              <p>
                The lab replays every public question once against the same seeded environment: {lab.counts.attempts}{" "}
                recorded attempts, {lab.counts.pass} passing and {lab.counts.fail} failing under the public labels.
                Your job is a verifier that agrees with the labels on all {lab.counts.attempts} without being handed
                the verdict.
              </p>
            </div>
            <div className="step-body">
              <VerifierLab attempts={lab.attempts} onScore={setVerifierScore} />
              <div className="grade-grader">
                <span className="label">Grade the grader</span>
                <p>
                  Before you move on, answer two questions in your head: what is the cheapest wrong verifier that
                  scores {lab.counts.attempts}/{lab.counts.attempts} against these public labels? And what correct
                  answer would your verifier wrongly fail? The first is the gaming question; the second is the
                  false-alarm question. Neither shows up in a single accuracy number.
                </p>
              </div>
            </div>
          </section>

          <section className="attempt-step" aria-labelledby="file-heading">
            <div className="step-head">
              <span className="step-num">Step 4 · File</span>
              <h2 id="file-heading">Turn a flaw into a finding</h2>
              <p>
                A finding is a defect a teammate can reproduce. Use a button in the reveal above to prefill one, or
                write your own. Findings go to the shared board and are public.
              </p>
            </div>
            <div className="step-body">
              <FindingForm attempts={lab.attempts} seed={findingSeed} />
            </div>
          </section>

          <section className="attempt-step" aria-labelledby="share-heading">
            <div className="step-head">
              <span className="step-num">Close · Share</span>
              <h2 id="share-heading">One line, if you want to share</h2>
              <p>
                Nothing leaves this browser unless you paste a SHARE line. Your lesson is yours to write; the template
                keeps it to one sentence and does not ask for client names or private traces.
              </p>
            </div>
            <div className="step-body">
              <div className="form-grid">
                <div className="field full">
                  <label htmlFor="lesson-input">Lesson · 20 words max</label>
                  <input
                    id="lesson-input"
                    className="input"
                    value={saved.lesson}
                    onChange={(event) => setSaved((current) => ({ ...current, lesson: event.target.value }))}
                    placeholder="The label is the oracle I had to test."
                    maxLength={160}
                  />
                  <span className={`hint${lessonWords > 20 ? " over-limit" : ""}`}>
                    {lessonWords} {lessonWords === 1 ? "word" : "words"}
                    {lessonWords > 20 ? " — the SHARE line uses the first 20." : ""}
                  </span>
                </div>
              </div>
              <div className="share-box">
                <pre className="share-line">{shareLine}</pre>
                <div className="share-controls">
                  <CopyButton text={shareLine} label="Copy SHARE line" className="btn btn-primary" />
                </div>
              </div>

              <div className="coach-prompt">
                <span className="label">Take it to the coach · eval-tutor</span>
                <pre className="share-line">{COACH_PROMPT}</pre>
                <div className="share-controls">
                  <CopyButton text={COACH_PROMPT} label="Copy coach prompt" className="btn" />
                  <a className="btn btn-ghost" href="/skills/eval-tutor">
                    Get the skill →
                  </a>
                </div>
              </div>
            </div>
          </section>
        </>
      ) : (
        <div className="lab-locked">
          <span className="label">Steps 2–4 unlock after you reveal</span>
          <p>
            Inspect the spans, write a verifier against all {lab.counts.attempts} recorded attempts, file a finding,
            and generate a SHARE line. Commit your prediction first — that is the point.
          </p>
        </div>
      )}
    </div>
  );
}
