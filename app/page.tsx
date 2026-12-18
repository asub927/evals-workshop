import goldenSet from "../data/golden/golden-set.json";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";

const GRADE_REQUEST = `curl -s https://evals-workshop.vercel.app/api/grade \\
  -H 'content-type: application/json' \\
  -d '{
    "questionId": "apple-fy2023-net-income",
    "answer": {
      "status": "answered",
      "value": 96995000000,
      "unit": "USD",
      "period": "FY2023",
      "citation": {
        "accession": "0000320193-25-000079",
        "form": "10-K",
        "filed": "2025-10-31"
      },
      "statement": "Apple reported net income of $96,995M in fiscal year 2023.",
      "caveats": []
    }
  }'`;

const GRADE_RESPONSE = `{ "questionId": "apple-fy2023-net-income", "kind": "answerable", "split": "seed",
  "correctness": true, "provenance": false, "pass": false, "layer": "L2", "reason": "citation_mismatch" }`;

const FINDING_REQUEST = `curl -s https://evals-workshop.vercel.app/api/findings \\
  -H 'content-type: application/json' \\
  -d '{
    "layer": "L2",
    "flaw": "citation-drift",
    "questionId": "apple-fy2023-net-income",
    "title": "verify passed a citation that was not the evidence row",
    "body": "verify checks that the filing contains the value somewhere. It never checks that the cited row is the one xbrl.normalize used.",
    "author": "your-name"
  }'`;

export default function HomePage() {
  const counts = goldenSet.counts;
  const total = goldenSet.questions.length;

  return (
    <main className="wrap">
      <SiteHeader />

      <section className="hero">
        <div>
          <span className="label">Season 1 · Evals · Essay 01 is live</span>
          <h1>
            Three confident answers. <em>One passes.</em>
          </h1>
          <div className="hero-actions">
            <a className="btn btn-primary" href="/essays/oracle-problem">
              Read essay 01
            </a>
            <a className="btn" href="/attempts/oracle-problem">
              Take the attempt
            </a>
            <a className="btn btn-ghost" href="/skills/eval-tutor">
              Get the coach skill
            </a>
          </div>
        </div>
        <p>
          Ledger answers financial questions from real SEC XBRL facts. It is seeded with flaws on purpose: a retry storm
          behind a correct number, a silent fallback serving last year&apos;s value, a citation that names the wrong
          10-K. The essays teach the eval practice; the attempt makes you prove it.
        </p>
      </section>

      <section className="section" aria-labelledby="start-heading">
        <div className="section-head">
          <h2 id="start-heading">Start with the oracle</h2>
          <span className="label">Essay · Attempt · Coach</span>
        </div>

        <div className="cards">
          <a className="card" href="/essays/oracle-problem">
            <span className="label">Essay 01 · The Oracle Problem, Again</span>
            <h3>What is your expected result, really?</h3>
            <p>
              Quality engineering&apos;s oldest problem returns inside the grader. The QE instinct — every test needs
              an expected result — is right, and it breaks in six specific places. Read the depth.
            </p>
            <ul className="facts">
              <li>
                <span>Reading time</span>
                <b>~14 min</b>
              </li>
              <li>
                <span>Spine</span>
                <b>you know → analog → where it breaks</b>
              </li>
            </ul>
          </a>

          <a className="card" href="/attempts/oracle-problem">
            <span className="label">Attempt 01 · ~30 minutes · no install</span>
            <h3>Predict. Inspect. Verify. File.</h3>
            <p>
              Call the verdict on three answers before anything is revealed. Then inspect the trace behind each and
              write a verifier, run in your browser against 11 recorded attempts, to see what it misses.
            </p>
            <ul className="facts">
              <li>
                <span>Oracle</span>
                <b>3 answers · 1 passes</b>
              </li>
              <li>
                <span>Verifier set</span>
                <b>11 public attempts</b>
              </li>
              <li>
                <span>Trust boundary</span>
                <b>held-out labels stay server-side</b>
              </li>
            </ul>
          </a>

          <a className="card" href="/skills/eval-tutor">
            <span className="label">Coach skill · eval-tutor v0</span>
            <h3>A Socratic tutor, installed or pasted</h3>
            <p>
              One question at a time, earned levels, a prediction ledger before every reveal, and the standing move:
              grade the grader. Raw <code>SKILL.md</code> and a paste-in block, for agents that can&apos;t install
              skills.
            </p>
            <ul className="facts">
              <li>
                <span>Install</span>
                <b>.agents/skills/eval-tutor</b>
              </li>
              <li>
                <span>Paste-in</span>
                <b>entire SKILL.md, copy once</b>
              </li>
            </ul>
          </a>
        </div>
      </section>

      <section className="section" id="demo" aria-labelledby="demo-heading">
        <div className="section-head">
          <h2 id="demo-heading">What Ledger does today</h2>
          <span className="label">make demo · deterministic replay · no API key</span>
        </div>

        <div className="cards">
          <article className="card">
            <span className="label">One environment, three seeded conditions</span>
            <h3>Apple FY2023, three questions</h3>
            <p>
              <code>make demo</code> seeds a retrying 503, a warm-cache snapshot from 2022-11-02, and a citation mode
              that prefers the latest filing. Nothing in the environment knows an expected answer.
            </p>
            <ul className="facts">
              <li>
                <span>Revenue · answers $383,285M</span>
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
              Labels are re-derived from bundled SEC companyconcept fixtures by test. Held-out labels stay server-side;
              the browser never receives them.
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
              Every trial gets its own OpenTelemetry tracer. Spans land as JSONL, then DuckDB writes{" "}
              <code>spans.parquet</code>, <code>trials.parquet</code> and <code>flaws.parquet</code>.
            </p>
            <ul className="facts">
              <li>
                <span>Flaw detectors read facts only</span>
                <b>no flaw labels on spans</b>
              </li>
              <li>
                <span>Three tools</span>
                <b>sec.fetch · xbrl.normalize · verify</b>
              </li>
              <li>
                <span>Optional live model</span>
                <b>AI_GATEWAY_API_KEY</b>
              </li>
            </ul>
          </article>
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
        <p className="hint" style={{ marginTop: 14 }}>
          The essay that opens Season 1 is about the oracle at the base of that pyramid: what your grader counts as
          correct, and what it quietly lets through.{" "}
          <a href="/essays/oracle-problem">Read The Oracle Problem, Again →</a>
        </p>
      </section>

      <section className="section" aria-labelledby="api-heading">
        <div className="section-head">
          <h2 id="api-heading">Two endpoints, no model behind them</h2>
          <span className="label">POST /api/grade · POST + GET /api/findings</span>
        </div>

        <div className="try-grid" style={{ marginTop: 20 }}>
          <div>
            <p style={{ marginTop: 0, color: "var(--muted)", fontSize: 15 }}>
              <code className="mono">POST /api/grade</code> compares a candidate answer with the sealed label on the
              server and returns pass/fail, the failing layer and a reason. The response never contains the expected
              value or accession. This is the trust boundary the attempt teaches.
            </p>
            <pre className="code">{GRADE_REQUEST}</pre>
            <pre className="code">{GRADE_RESPONSE}</pre>
          </div>

          <div className="endpoint">
            <span className="label">Findings board</span>
            <p>
              <code className="mono">POST /api/findings</code> records a defect. Production uses the connected Vercel
              Blob store; <code className="mono">DATABASE_URL</code> selects Postgres when present; locally it appends
              to <code className="mono">data/findings/findings.jsonl</code>.{" "}
              <code className="mono">GET /api/findings?limit=20</code> lists newest first.
            </p>
            <pre className="code">{FINDING_REQUEST}</pre>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="diagrams-heading">
        <div className="section-head">
          <h2 id="diagrams-heading">The system, drawn</h2>
          <span className="label">self-contained HTML · inline SVG</span>
        </div>
        <div className="cards">
          <a className="card" href="/diagrams/02-trial-trace.html">
            <span className="label">Sequence</span>
            <h3>One trial as a trace</h3>
            <p>Five named spans from question to answer, and the silent-fallback gap where a fetch should be.</p>
          </a>
          <a className="card" href="/diagrams/03-eval-pyramid.html">
            <span className="label">Pyramid</span>
            <h3>The six-layer eval pyramid</h3>
            <p>L1 correctness at the base through L6 regression at the top, each layer with its owning question.</p>
          </a>
          <a className="card" href="/diagrams/06-golden-set-splits.html">
            <span className="label">Nested rings</span>
            <h3>The golden set</h3>
            <p>Seed, held-out, abstention, adversarial — what ships to the browser and what stays sealed.</p>
          </a>
        </div>
        <p className="hint" style={{ marginTop: 14 }}>
          <a href="/diagrams/index.html">All nine diagrams →</a>
        </p>
      </section>

      <SiteFooter />
    </main>
  );
}
