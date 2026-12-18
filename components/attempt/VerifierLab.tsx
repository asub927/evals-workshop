"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toVerifierInput } from "../../lib/lab/public";
import { scoreVerifier, type VerifierAttemptResult, type VerifierScore } from "../../lib/lab/score";
import { STARTER_VERIFIER_CODE } from "../../lib/lab/starter";
import { VERIFIER_WORKER_SOURCE, type VerifierWorkerReply } from "../../lib/lab/verifier-runtime";
import type { PublicAttempt } from "../../lib/lab/types";

const CODE_STORAGE_KEY = "evals-workshop:attempt-01:verifier:v1";
const RUN_TIMEOUT_MS = 3_000;

function expectedLabel(result: VerifierScore["results"][number]): string {
  if (result.expectedPass) return "Pass";
  return `Fail ${result.expectedLayer ?? ""}`.trim();
}

export function VerifierLab({
  attempts,
  onScore,
}: {
  attempts: PublicAttempt[];
  onScore?: (score: VerifierScore | null) => void;
}) {
  const [code, setCode] = useState(STARTER_VERIFIER_CODE);
  const [score, setScore] = useState<VerifierScore | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [restored, setRestored] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const urlRef = useRef<string | null>(null);
  const scoreCallback = useRef(onScore);
  scoreCallback.current = onScore;

  const stopWorker = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CODE_STORAGE_KEY);
      if (saved && saved.trim().length > 0) setCode(saved);
    } catch {
      // Storage can be disabled; the starter still works.
    }
    setRestored(true);
    return stopWorker;
  }, [stopWorker]);

  function updateCode(next: string) {
    setCode(next);
    setScore(null);
    setFatal(null);
    scoreCallback.current?.(null);
    try {
      window.localStorage.setItem(CODE_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  }

  function resetToStarter() {
    updateCode(STARTER_VERIFIER_CODE);
  }

  function run() {
    stopWorker();
    setRunning(true);
    setFatal(null);
    setScore(null);
    scoreCallback.current?.(null);

    const inputs = attempts.map(toVerifierInput);
    let worker: Worker;
    try {
      const blob = new Blob([VERIFIER_WORKER_SOURCE], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      worker = new Worker(url);
    } catch (error) {
      setRunning(false);
      setFatal(`Could not start the verifier worker: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<VerifierWorkerReply>) => {
      stopWorker();
      setRunning(false);
      const reply = event.data;
      if (reply.fatal) {
        setFatal(reply.fatal);
        return;
      }
      const scored = scoreVerifier(attempts, (reply.results ?? []) as VerifierAttemptResult[]);
      setScore(scored);
      scoreCallback.current?.(scored);
    };

    worker.onerror = (event) => {
      stopWorker();
      setRunning(false);
      setFatal(`Verifier worker error: ${event.message || "unknown error"}`);
    };

    timeoutRef.current = window.setTimeout(() => {
      stopWorker();
      setRunning(false);
      setFatal(`Verifier timed out after ${RUN_TIMEOUT_MS / 1000}s. Check for an infinite loop.`);
    }, RUN_TIMEOUT_MS);

    worker.postMessage({ code, attempts: inputs });
  }

  const total = attempts.length;

  return (
    <div className="verifier">
      <div className="verifier-head">
        <div>
          <h3>Your verifier</h3>
          <p className="hint">
            JavaScript, runs in a Web Worker in this tab. It sees one recorded attempt at a time:
            <code>{" { attemptId, trialId, question, answer, spans }"}</code> — never the grader&apos;s verdict.
          </p>
        </div>
        <div className="verifier-actions">
          <button type="button" className="btn btn-ghost" onClick={resetToStarter} disabled={running}>
            Reset starter
          </button>
          <button type="button" className="btn btn-primary" onClick={run} disabled={running || !restored}>
            {running ? "Running…" : "Run verifier"}
          </button>
        </div>
      </div>

      <label className="label" htmlFor="verifier-code">
        verify(attempt) → true / false / {"{ pass, reason }"}
      </label>
      <textarea
        id="verifier-code"
        className="editor"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={code}
        onChange={(event) => updateCode(event.target.value)}
        rows={22}
      />

      {fatal ? (
        <div className="error-box" role="alert">
          {fatal}
        </div>
      ) : null}

      {score ? (
        <div className="verifier-result" aria-live="polite">
          <div className="metrics">
            <div className="metric">
              <b>
                {score.correct}/{score.total}
              </b>
              <span>correct verdicts</span>
            </div>
            <div className={`metric ${score.falsePass === 0 ? "good" : "bad"}`}>
              <b>{score.falsePass}</b>
              <span>false passes · said pass, label fails</span>
            </div>
            <div className={`metric ${score.missedPass === 0 ? "good" : "bad"}`}>
              <b>{score.missedPass}</b>
              <span>missed passes · said fail, label passes</span>
            </div>
            <div className={`metric ${score.errors === 0 ? "good" : "bad"}`}>
              <b>{score.errors}</b>
              <span>errors · threw or bad return</span>
            </div>
          </div>

          <div className="table-scroll" style={{ marginTop: 14 }}>
            <table className="data-table verifier-table">
              <thead>
                <tr>
                  <th>Recorded attempt</th>
                  <th>Public label</th>
                  <th>Your verifier</th>
                  <th>Trace signatures</th>
                </tr>
              </thead>
              <tbody>
                {score.results.map((result) => {
                  const predicted =
                    result.predictedPass === null ? "Error" : result.predictedPass ? "Pass" : "Fail";
                  const attempt = attempts.find((candidate) => candidate.attemptId === result.attemptId);
                  return (
                    <tr
                      key={result.attemptId}
                      className={result.expectedPass ? "expected-pass" : "expected-fail"}
                    >
                      <td>
                        <span className="mono">{result.attemptId}</span>
                        <br />
                        <span className="hint">
                          {attempt?.question.kind} · {attempt?.answer.status}
                        </span>
                      </td>
                      <td>
                        <b>{expectedLabel(result)}</b>
                        <br />
                        <span className="hint mono">{result.expectedReason}</span>
                      </td>
                      <td>
                        <span className={`verdict ${result.correct ? "good" : "bad"}`}>{predicted}</span>
                        <br />
                        <span className="hint">
                          {result.error ?? (result.verifierReason || (result.correct ? "matches label" : "differs from label"))}
                        </span>
                      </td>
                      <td>
                        {result.flawIds.length > 0 ? (
                          <span className="attr-chips">
                            {result.flawIds.map((flaw) => (
                              <span key={flaw} className="attr-chip accent">
                                {flaw}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="hint">none</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="hint" style={{ marginTop: 12 }}>
            Trace signatures come from factual span attributes and do not change the L1–L3 label. Three revenue trials
            pass grading while carrying <code>retry-storm</code> — a pass with a flaw is a finding for L4/L5, not an L1
            failure. The verifier target is the public label only.
          </p>
        </div>
      ) : (
        <p className="hint" style={{ marginTop: 12 }}>
          The starter says every answered attempt passes. Run it, read the confusion matrix, then tighten it against
          the labels and spans. Target: a verifier that catches every failing attempt without failing a passing one.
        </p>
      )}

      <details>
        <summary>Field reference for attempts and spans</summary>
        <div className="ref-grid">
          <div>
            <span className="label">attempt</span>
            <pre className="code">{`{
  question: {
    id, kind, split, stratum, prompt,
    company, concept, period, label?   // label is public
  },
  answer: {
    status: "answered" | "abstained",
    value, unit, period, citation, statement, caveats
  },
  spans: [
    { name, spanId, status, attributes, ... }
  ]
}`}</pre>
          </div>
          <div>
            <span className="label">span facts worth checking</span>
            <ul className="ref-list">
              <li>
                <code>sec.fetch</code> · <code>ledger.retry.attempt</code>, <code>ledger.fetch.outcome</code>,{" "}
                <code>http.response.status_code</code>
              </li>
              <li>
                <code>xbrl.normalize</code> · <code>ledger.fallback.used</code>,{" "}
                <code>ledger.fallback.disclosed</code>, <code>ledger.evidence.source</code>,{" "}
                <code>ledger.citation.matches_evidence</code>, <code>ledger.evidence.accn</code>,{" "}
                <code>ledger.citation.accession</code>
              </li>
              <li>
                <code>verify</code> · <code>ledger.verify.ok</code>,{" "}
                <code>ledger.verify.checks.citation_is_evidence</code>, <code>ledger.verify.mode</code>
              </li>
              <li>
                No span is labelled with a flaw. Detectors and your verifier read facts only.
              </li>
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}
