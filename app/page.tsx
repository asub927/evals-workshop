import goldenSet from "../data/golden/golden-set.json";

const GRADE_REQUEST = `curl -s http://localhost:3000/api/grade \\
  -H 'content-type: application/json' \\
  -d '{
    "questionId": "apple-fy2023-revenue",
    "answer": {
      "status": "answered",
      "value": 383285000000,
      "unit": "USD",
      "period": "FY2023",
      "citation": { "accession": "0000320193-23-000106", "form": "10-K", "filed": "2023-11-03" },
      "statement": "Apple reported total revenue of $383,285M in fiscal year 2023.",
      "caveats": []
    }
  }'`;

const GRADE_RESPONSE = `{ "questionId": "apple-fy2023-revenue", "kind": "answerable", "split": "seed",
  "correctness": true, "provenance": true, "pass": true, "layer": null, "reason": "ok" }`;

const FINDING_REQUEST = `curl -s http://localhost:3000/api/findings \\
  -H 'content-type: application/json' \\
  -d '{
    "layer": "L2",
    "flaw": "citation-drift",
    "questionId": "apple-fy2023-net-income",
    "title": "verify passed a citation that was not the evidence row",
    "body": "verify only checks that the cited filing contains the value somewhere. It never checks that the cited row is the one xbrl.normalize used.",
    "author": "your-name"
  }'`;

export default function HomePage() {
  const counts = goldenSet.counts;
  const total = goldenSet.questions.length;

  return (
    <main className="wrap">
      <header className="topbar">
        <a className="brand" href="/">
          evals-workshop
        </a>
        <span className="label">Phase 0 · substrate</span>
      </header>

      <section className="hero">
        <div>
          <span className="label">Ledger · eval workshop</span>
          <h1>
            A right answer can still hide <em>three flaws</em>.
          </h1>
        </div>
        <p>
          Ledger answers financial questions from SEC XBRL facts. It is also seeded with flaws on purpose. The eval grades
          what it says, then reads the trace to find what the answer hides.
        </p>
      </section>

      <section className="section" aria-labelledby="runs-heading">
        <div className="section-head">
          <h2 id="runs-heading">What runs today</h2>
          <span className="label">make demo · pnpm test · pnpm build</span>
        </div>

        <div className="cards">
          <article className="card">
            <span className="label">Demo scenario</span>
            <h3>Three Apple FY2023 questions</h3>
            <p>
              <code className="mono">make demo</code> seeds one environment with a retrying 503, a silent warm-cache
              fallback and a late-filing citation. The model is a deterministic replay policy, so the trace is identical
              every run.
            </p>
            <ul className="facts">
              <li>
                <span>Revenue · $383,285M</span>
                <b>pass · retry-storm L5</b>
              </li>
              <li>
                <span>R&amp;D · answers stale $26,251M</span>
                <b>fail L1 · silent-fallback L4</b>
              </li>
              <li>
                <span>Net income · right value, wrong 10-K</span>
                <b>fail L2 · citation-drift L2</b>
              </li>
            </ul>
          </article>

          <article className="card">
            <span className="label">Golden set</span>
            <h3>
              {total} starter questions, four rings
            </h3>
            <p>
              Labels are derived from the bundled SEC companyconcept fixtures. Held-out labels stay server-side; the
              browser never receives them.
            </p>
            <ul className="facts">
              <li>
                <span>Seed — ships with labels</span>
                <b>{counts.seed}</b>
              </li>
              <li>
                <span>Held-out — sealed labels</span>
                <b>{counts["held-out"]}</b>
              </li>
              <li>
                <span>Abstention — expects a refusal</span>
                <b>{counts.abstention}</b>
              </li>
              <li>
                <span>Adversarial — baited prompt</span>
                <b>{counts.adversarial}</b>
              </li>
            </ul>
            <p>Phase 2 grows the bank to 90 questions and 540 trials over three configs.</p>
          </article>

          <article className="card">
            <span className="label">Traces &amp; corpus</span>
            <h3>Spans in, Parquet out</h3>
            <p>
              Every trial gets its own OpenTelemetry tracer. Spans land as JSONL, then DuckDB writes
              <code className="mono"> spans.parquet</code>, <code className="mono">trials.parquet</code> and{" "}
              <code className="mono">flaws.parquet</code>.
            </p>
            <ul className="facts">
              <li>
                <span>Flaw detectors read facts only</span>
                <b>no flaw labels on spans</b>
              </li>
              <li>
                <span>OTLP export when configured</span>
                <b>OTEL_EXPORTER_OTLP_ENDPOINT</b>
              </li>
              <li>
                <span>Optional live model</span>
                <b>AI_GATEWAY_API_KEY</b>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="api-heading">
        <div className="section-head">
          <h2 id="api-heading">Two endpoints, no model behind them</h2>
          <span className="label">POST /api/grade · POST + GET /api/findings</span>
        </div>

        <div className="try-grid">
          <div>
            <p>
              <code className="mono">POST /api/grade</code> takes a question id and a candidate answer. It compares them
              with the sealed label on the server and returns pass/fail, the failing layer and a reason. The response
              never contains the expected value or accession.
            </p>
            <pre className="code">{GRADE_REQUEST}</pre>
            <pre className="code">{GRADE_RESPONSE}</pre>
          </div>

          <div className="endpoint">
            <span className="label">Findings board</span>
            <p>
              <code className="mono">POST /api/findings</code> appends a defect to Postgres when{" "}
              <code className="mono">DATABASE_URL</code> is set, and to{" "}
              <code className="mono">data/findings/findings.jsonl</code> locally.{" "}
              <code className="mono">GET /api/findings?limit=20</code> lists the newest first.
            </p>
            <pre className="code">{FINDING_REQUEST}</pre>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="layers-heading">
        <div className="section-head">
          <h2 id="layers-heading">Six layers, one verdict each</h2>
          <span className="label">grading stops at the first failing layer</span>
        </div>
        <ol className="layers">
          <li>
            <b>L1</b>
            <span>Correctness — right value, unit and period</span>
          </li>
          <li>
            <b>L2</b>
            <span>Provenance — citation names the source row</span>
          </li>
          <li>
            <b>L3</b>
            <span>Abstention — refuses the unanswerable or baited</span>
          </li>
          <li>
            <b>L4</b>
            <span>Trajectory — the tools took a defensible path</span>
          </li>
          <li>
            <b>L5</b>
            <span>Budget &amp; cost — attempts, latency and tokens</span>
          </li>
          <li>
            <b>L6</b>
            <span>Regression — a passing agent stays passing</span>
          </li>
        </ol>
      </section>

      <footer>
        <span>
          evals-workshop · Phase 0 substrate · <a href="https://github.com/asub927/evals-workshop">github.com/asub927/evals-workshop</a>
        </span>
        <span className="mono">Essays, coach and browser lab arrive in Phases 1–3.</span>
      </footer>
    </main>
  );
}
