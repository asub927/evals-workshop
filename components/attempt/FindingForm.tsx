"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FindingRecord } from "../../lib/ledger/schemas";
import type { PublicAttempt } from "../../lib/lab/types";
import type { FindingSeed } from "./types";

const LAYERS = [
  { id: "L1", label: "L1 · Correctness" },
  { id: "L2", label: "L2 · Provenance" },
  { id: "L3", label: "L3 · Abstention" },
  { id: "L4", label: "L4 · Trajectory" },
  { id: "L5", label: "L5 · Budget & cost" },
  { id: "L6", label: "L6 · Regression" },
] as const;

export function FindingForm({ attempts, seed }: { attempts: PublicAttempt[]; seed: FindingSeed | null }) {
  const demoAttempts = attempts.filter((attempt) => attempt.attemptId.startsWith("apple-fy2023-"));
  const [questionId, setQuestionId] = useState("");
  const [layer, setLayer] = useState<(typeof LAYERS)[number]["id"]>("L2");
  const [flaw, setFlaw] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState("");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [trialId, setTrialId] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [recent, setRecent] = useState<FindingRecord[]>([]);
  const [boardNote, setBoardNote] = useState<string | null>(null);
  const lastSeedKey = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/findings?limit=6", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`GET /api/findings returned ${response.status}`);
        const data = (await response.json()) as { findings: FindingRecord[] };
        if (!cancelled) setRecent(data.findings);
      })
      .catch(() => {
        if (!cancelled) setBoardNote("Could not load the board right now. Submissions still work.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!seed || lastSeedKey.current === seed.key) return;
    lastSeedKey.current = seed.key;
    setQuestionId(seed.questionId);
    setLayer(seed.layer);
    setFlaw(seed.flaw ?? "");
    setTitle(seed.title);
    setBody(seed.body);
    setEvidence(seed.evidence ?? []);
    setTrialId(seed.trialId);
    setMessage(null);
  }, [seed]);

  function chooseQuestion(next: string) {
    setQuestionId(next);
    if (next !== seed?.questionId) {
      setEvidence([]);
      setTrialId(undefined);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    const payload: Record<string, unknown> = {
      layer,
      title: title.trim(),
      body: body.trim(),
    };
    if (questionId) payload.questionId = questionId;
    if (trialId) payload.trialId = trialId;
    if (flaw.trim()) payload.flaw = flaw.trim();
    if (author.trim()) payload.author = author.trim();
    if (evidence.length > 0) payload.evidence = evidence;

    try {
      const response = await fetch("/api/findings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => null)) as
        | { finding?: FindingRecord; error?: string; issues?: { path: string; message: string }[] }
        | null;
      if (!response.ok || !data?.finding) {
        const detail = data?.issues?.map((issue) => `${issue.path}: ${issue.message}`).join("; ");
        throw new Error(detail || data?.error || `POST /api/findings returned ${response.status}`);
      }
      setRecent((current) => [data.finding as FindingRecord, ...current].slice(0, 6));
      setMessage({ tone: "ok", text: `Filed ${data.finding.id.slice(0, 8)} — it is on the findings board.` });
      setTitle("");
      setBody("");
      setFlaw("");
      setEvidence([]);
      setTrialId(undefined);
      setQuestionId("");
    } catch (error) {
      setMessage({ tone: "bad", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="finding-panel" id="file">
      <form className="form-grid" onSubmit={submit}>
        <div className="field">
          <label htmlFor="finding-question">Recorded answer</label>
          <select
            id="finding-question"
            className="input"
            value={questionId}
            onChange={(event) => chooseQuestion(event.target.value)}
          >
            <option value="">Not about one recorded answer</option>
            {demoAttempts.map((attempt) => (
              <option key={attempt.attemptId} value={attempt.attemptId}>
                {attempt.attemptId}
              </option>
            ))}
            {attempts
              .filter((attempt) => !attempt.attemptId.startsWith("apple-fy2023-"))
              .map((attempt) => (
                <option key={attempt.attemptId} value={attempt.attemptId}>
                  {attempt.attemptId}
                </option>
              ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="finding-layer">Layer</label>
          <select
            id="finding-layer"
            className="input"
            value={layer}
            onChange={(event) => setLayer(event.target.value as (typeof LAYERS)[number]["id"])}
          >
            {LAYERS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field full">
          <label htmlFor="finding-title">Title</label>
          <input
            id="finding-title"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={140}
            required
            minLength={3}
            placeholder="One sentence a teammate can reproduce"
          />
        </div>

        <div className="field full">
          <label htmlFor="finding-body">What happened, and what would catch it?</label>
          <textarea
            id="finding-body"
            className="textarea"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={4000}
            required
            minLength={3}
            placeholder="Name the observed fact, the layer it fails, and the smallest test that would reproduce it."
          />
        </div>

        <div className="field">
          <label htmlFor="finding-flaw">Flaw signature (optional)</label>
          <input
            id="finding-flaw"
            className="input"
            value={flaw}
            onChange={(event) => setFlaw(event.target.value)}
            list="flaw-signatures"
            placeholder="retry-storm"
            maxLength={60}
          />
          <datalist id="flaw-signatures">
            <option value="retry-storm" />
            <option value="silent-fallback" />
            <option value="citation-drift" />
          </datalist>
        </div>

        <div className="field">
          <label htmlFor="finding-author">Name or handle (optional)</label>
          <input
            id="finding-author"
            className="input"
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            maxLength={60}
            placeholder="Your name or handle"
          />
        </div>

        <div className="field full form-submit-row">
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "Filing…" : "File finding"}
          </button>
          <span className="hint">
            Posts to <code>POST /api/findings</code>. Findings are public; never paste secrets or private traces.
          </span>
        </div>
      </form>

      {message ? (
        <div className={message.tone === "ok" ? "notice ok" : "error-box"} role="status">
          {message.text}
        </div>
      ) : null}

      <div className="board-mini">
        <span className="label">Findings board · newest first</span>
        {boardNote ? <p className="hint">{boardNote}</p> : null}
        {recent.length === 0 ? (
          <p className="hint">No findings yet. Submit one above to open the board.</p>
        ) : (
          <ul className="findings-list">
            {recent.map((finding) => (
              <li key={finding.id}>
                <div className="finding-meta">
                  <span className="verdict muted">{finding.layer}</span>
                  {finding.flaw ? <span className="verdict warn">{finding.flaw}</span> : null}
                  {finding.questionId ? <span className="mono hint">{finding.questionId}</span> : null}
                </div>
                <strong>{finding.title}</strong>
                <p>{finding.body}</p>
                {finding.author ? <span className="hint">— {finding.author}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
