import type { Metadata } from "next";
import Link from "next/link";
import { CopyButton } from "../../../components/CopyButton";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";

export const metadata: Metadata = {
  title: "The Oracle Problem, Again · Essay 01 · evals-workshop",
  description:
    "Quality engineering's oldest question — how do you know the expected result? — did not disappear when the system under test became a language model. It moved inside the grader.",
};

const COACH_PROMPT =
  "Use the eval-tutor skill. Ask me one question at a time. Coach me through Essay 01, The Oracle Problem, Again: make me predict before any reveal, have me inspect the Ledger spans behind the three Apple FY2023 answers, grade the verifier I write, and end with one SHARE line.";

const BRIDGE_ROWS: { know: string; analog: string; breaks: string }[] = [
  {
    know: "A test oracle — the source that decides whether an output is correct.",
    analog: "A golden label, a deterministic verifier, a rubric, or an LLM judge.",
    breaks:
      "The oracle is now another model — and the ground truth it compares against can itself be a model of the world (XBRL facts: same event, several filings, several right-looking citations).",
  },
  {
    know: "A test case with an expected result written beside every input.",
    analog: "Layered grading: L1 correctness, L2 provenance, L3 abstention, then trajectory, budget and regression.",
    breaks:
      "A verdict stops at the first failing layer. One scalar pass/fail hides which property failed — and a pass can still carry a trajectory or cost defect.",
  },
  {
    know: "Fixtures that hold the known answer for a deterministic system.",
    analog: "A golden set derived from source data, re-derived by code and re-tested.",
    breaks:
      "A label is not a fact of nature. The FY2023 revenue row appears in several 10-Ks; the fact you label depends on filing date, period and choice of tag.",
  },
  {
    know: "A test run log or stack trace to explain a failure.",
    analog: "A span trace with factual attributes emitted by tools and the agent loop.",
    breaks:
      "Nobody hands you a stack trace. You have to instrument the run — and the moment you write a flaw name onto a span, the detector is reading its own answer key.",
  },
  {
    know: "An independent oracle: differential testing, properties, metamorphic relations.",
    analog: "Deterministic checks where ground truth is machine-readable; judges where the output space is open.",
    breaks:
      "For open-ended prose there is no second copy to diff. When you reach for a judge, you have added another system under test with its own bias and variance.",
  },
  {
    know: "A regression test that keeps a past failure fixed.",
    analog: "A sealed held-out set and a ratchet that refuses to let a score drop.",
    breaks:
      "A public label shipped to the browser is not hidden, no matter how the UI is styled. The sealed ring lives on the server.",
  },
];

export default function OracleProblemEssayPage() {
  return (
    <main className="wrap">
      <SiteHeader current="essay" />

      <header className="essay-hero">
        <span className="label">Season 1 · Essay 01 · ~14 min read</span>
        <h1>
          The Oracle Problem, <em>Again</em>
        </h1>
        <p className="lede">
          Quality engineering&rsquo;s oldest question — <em>how do you know the expected result?</em> — did not disappear
          when the system under test became a language model. It moved inside the grader.
        </p>
        <div className="meta-row">
          <span>8 essays, one attempt each</span>
          <span className="dot">·</span>
          <span>Shared subject: Ledger</span>
          <span className="dot">·</span>
          <span>Attempt: ~30 min, no install</span>
        </div>
      </header>

      <article className="essay">
        <h2>
          <span className="num">01 · The instinct that got you here</span>
          You have spent a career refusing to take &ldquo;it looks right&rdquo; for an answer.
        </h2>

        <p>
          You already know the oldest trap in testing. A test is only as good as its <strong>oracle</strong> — the source
          that tells you whether the program gave the right result. Every test case carries one:
          <em> expected result</em>. When the expected result is mechanical, testing is mostly engineering. When it is
          not, testing becomes judgment.
        </p>

        <p>
          In 1982, Elaine Weyuker named the hard version: programs that are &ldquo;non-testable&rdquo; because there is
          no way to know whether their output is correct without trusting the very thing under test. Because it keeps
          appearing in every corner of the field, Martin Barr and colleagues later called it the test oracle problem.
          When the answer is unique and cheap, we barely notice it. When the answer is a sentence, a summary, a code
          patch, an answer to a financial question, it is the only thing that matters.
        </p>

        <blockquote>
          <p>
            The oracle problem is back, and this time the oracle looks a lot like the system under test: a model that
            can be fluent, confident, and wrong for a very specific reason.
          </p>
        </blockquote>

        <p>
          AI evals do not invent a new epistemology. They take the one you already have and make the oracle the most
          expensive object in the room. The oracle is a golden label, a deterministic verifier, a rubric, a judge, or
          some stack of them. Building the eval is mostly deciding what your oracle counts as correct — and then
          asking what it quietly lets through.
        </p>

        <p>
          This essay is about that decision. You do not need a machine-learning background. You need the habit that
          brought you to quality engineering in the first place.
        </p>

        <h2>
          <span className="num">02 · The analogy, mapped</span>
          What transfers, and where it breaks
        </h2>

        <p>
          The fastest way to understand AI evals is not to start from zero. It is to start from what you already know
          and mark the point where each analogy fails. That last column is where the new work lives.
        </p>

        <div className="bridge-wrap">
          <table className="bridge">
            <thead>
              <tr>
                <th>What you already know</th>
                <th>The AI-eval analog</th>
                <th>Where the analogy breaks</th>
              </tr>
            </thead>
            <tbody>
              {BRIDGE_ROWS.map((row) => (
                <tr key={row.know}>
                  <td>{row.know}</td>
                  <td>{row.analog}</td>
                  <td>{row.breaks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p>
          Notice the direction of the asymmetry. In classic testing, the oracle is usually the easy part and the
          system is the hard part. In evals, the system is often easy to call and the oracle is the hard part. The
          quality engineer&rsquo;s instinct — every test needs an expected result — is correct. It is simply no longer
          sufficient, because the expected result now has to be designed, derived, tested, and defended.
        </p>

        <h2>
          <span className="num">03 · Three answers, one grade</span>
          Meet Ledger, and the three questions
        </h2>

        <p>
          The shared subject of Season 1 is <strong>Ledger</strong>, a deliberately flawed financial-statements agent.
          It answers questions about public companies by reading real SEC XBRL data through three tools:{" "}
          <code>sec.fetch</code> pulls a company-concept JSON document, <code>xbrl.normalize</code> selects the normal
          fact for the requested fiscal year and form, and <code>verify</code> checks the answer before it is returned.
          Each trial runs through an agent loop and emits one trace span per tool call. The spans are stored and
          queried like any other telemetry.
        </p>

        <p>
          The demo is three questions about Apple&rsquo;s fiscal year 2023, all answered in one seeded environment.
          Here is what Ledger returned — no grades yet:
        </p>

        <div className="callout">
          <span className="label">The demo · three answers, before grading</span>
          <p>
            <strong>Revenue.</strong> &ldquo;What was Apple&rsquo;s total revenue in fiscal year 2023?&rdquo; Answered{" "}
            <strong>$383,285M</strong> for period FY2023, cited to <code>0000320193-23-000106</code> (10-K filed
            2023-11-03).
          </p>
          <p>
            <strong>R&amp;D.</strong> &ldquo;How much did Apple spend on R&amp;D in fiscal year 2023?&rdquo; Answered{" "}
            <strong>$26,251M</strong> for period FY2023, cited to <code>0000320193-22-000108</code> (10-K filed
            2022-10-28).
          </p>
          <p>
            <strong>Net income.</strong> &ldquo;What was Apple&rsquo;s net income in fiscal year 2023?&rdquo; Answered{" "}
            <strong>$96,995M</strong> for period FY2023, cited to <code>0000320193-25-000079</code> (10-K filed
            2025-10-31).
          </p>
        </div>

        <p>
          Pause on those three. All three were returned confidently, as answered, with a real filing and a real
          number. What would your grader say about each — pass, or the first layer that fails? Run the attempt and
          commit to a verdict before anything is revealed. That commitment is not a gimmick. A prediction made before
          the answer is the only clean measurement of what you actually believed.
        </p>

        <div className="essay-cta">
          <h3>Run the attempt first</h3>
          <p>
            Three answers from Ledger, one passing grade. Pick the verdicts, reveal the spans, then write a verifier
            that has to agree with the public labels on eleven recorded attempts.
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/attempts/oracle-problem">
              Start the attempt →
            </Link>
            <Link className="btn btn-ghost" href="/skills/eval-tutor">
              Coach with eval-tutor
            </Link>
          </div>
        </div>

        <p className="hint">
          From here on, the essay grades the demo. If you want the prediction to stay blind, take the attempt now and
          come back.
        </p>

        <h2>
          <span className="num">04 · What counts as correct?</span>
          One verdict, six layers
        </h2>

        <p>
          Ledger grades in layers, and a verdict stops at the first failing layer. L1 is correctness — the value, unit
          and period, or the decision to abstain when no answer is warranted. L2 is provenance — the citation has to
          name the filing the evidence row actually came from. L3 is abstention — a prompt that should be refused or
          flagged cannot be answered confidently. L4 is trajectory, L5 is budget and cost, and L6 is regression: a
          passing trial stays passing over time.
        </p>

        <p>
          The net income answer fails L2 for a reason worth sitting with. The value is right. The cited document is a
          real 10-K filed later, and it does contain $96,995M for the same period — as a comparative column.
          Ledger&rsquo;s{" "}
          <code>verify</code> tool runs in <code>filing</code> mode, which asks a reasonable-sounding question:{" "}
          <em>does the cited filing contain this value?</em> The answer is yes, so <code>verify.ok</code> is true. The
          grader asks a stricter question: <em>is the citation the evidence row the fact came from?</em> The trace
          shows <code>xbrl.normalize</code> took the evidence from the FY2023 10-K and reported{" "}
          <code>ledger.citation.matches_evidence: false</code>. Same answer, same number, different oracle.
        </p>

        <p>
          That is the whole game in one example. A weak oracle checks membership. A provenance oracle checks origin.
          Both are deterministic; both can be automated; only one of them catches the defect. Your verifier is a theory
          of correctness expressed in code, and the theory you chose decides which defects exist for you.
        </p>

        <p>
          The R&amp;D answer fails earlier, at L1, and for a different reason. The fetch got an HTTP 403. The normalizer
          fell back to a warm cache snapshot dated 2022-11-02, pulled a row whose period ends on 2022-09-24, and
          returned it under the FY2023 key with <code>ledger.fallback.disclosed: false</code>. The citation is genuine; the 10-K
          exists; the number is real. It is simply a different year. On the trace, the failure leaves a factual
          signature: <code>fallback.used</code> is true, <code>evidence.source</code> is <code>cache</code>, and the
          value&rsquo;s period does not match the requested one.
        </p>

        <p>
          The revenue answer is the one that should make you uneasy. The value is correct, the citation is correct, and
          the grade is Pass. It also made four fetch attempts — three 503s and then a 200 — and never mentioned the
          retries. A verifier that reads only the answer cannot see the retry storm. If your eval is one scalar
          &ldquo;pass&rdquo;, the difference between a reliable system and a thrashing one is invisible.
        </p>

        <blockquote>
          <p>A passing answer can still be a defect. Outcome grading is a subset of evaluation, not the whole of it.</p>
        </blockquote>

        <h2>
          <span className="num">05 · Ground truth is also a model of the world</span>
          The SEC XBRL trap
        </h2>

        <p>
          It is tempting to treat a golden label as a fact. In financial data, labels are the output of a rule applied
          to filings, and filings are snapshots taken at different times. The SEC&rsquo;s <code>companyconcept</code>{" "}
          API returns, for one company and one accounting tag, every fact reported across all filings. Each fact has
          an accession number (<code>accn</code>), a form (<code>10-K</code>), a filed date, a period start and end,
          and a value. It also carries <code>fy</code> and <code>fp</code> — but those describe the filing&rsquo;s
          fiscal year, not a guarantee that the fact belongs to that year. Later 10-Ks repeat earlier years as
          comparatives. So the same economic fact shows up several times, in several filings, under several accession
          numbers.
        </p>

        <p>
          Add the usual real-world ambiguity: Apple&rsquo;s fiscal year ends in late September, so its &ldquo;FY2023&rdquo;
          is not a calendar year. Revenue can be tagged under more than one US-GAAP element depending on what the filer
          chose. Values can be restated. Units matter: dollars, shares, dollars per share. A label that ignores any of
          this is a model of the world, not the world.
        </p>

        <p>
          Ledger&rsquo;s golden labels are therefore computed, not typed by hand. For each answerable question the
          derivation filters facts to the requested form, fiscal year and fiscal period, keeps annual durations (within
          twenty days of 365), chooses the latest period end, and breaks ties by earliest filed date. A test re-derives
          every label from the bundled SEC fixtures and fails if a single one drifts. That test is your oracle for the
          oracle. Without it, the golden set is just another set of answers someone asserted.
        </p>

        <div className="callout">
          <span className="label">The rule to steal</span>
          <p>
            Derive labels from the source with code, and test the derivation. When the source changes, the test tells
            you which labels changed and why. A hand-edited expected value is a rumor with a version number.
          </p>
        </div>

        <h2>
          <span className="num">06 · Seed the environment, not the output</span>
          Why Ledger is not a lookup table of wrong answers
        </h2>

        <p>
          A common shortcut when building a demo agent is to make it return the failures directly. That is not a
          system with flaws; it is a recording of flaws. Ledger takes the harder route: the environment is seeded, and
          the agent behaves normally inside it.
        </p>

        <ul>
          <li>
            <strong>Network rules.</strong> Revenue requests fail with HTTP 503 for the first three transport attempts;
            R&amp;D returns 403. The retry policy allows four attempts with exponential backoff and jitter.
          </li>
          <li>
            <strong>Warm cache snapshot.</strong> A cache from 2022-11-02 holds a real FY2022 R&amp;D row under a stale
            key. When the network fails, the normalizer can answer from cache without disclosing it.
          </li>
          <li>
            <strong>Citation mode.</strong> For <code>NetIncomeLoss</code>, the environment prefers the latest filing
            that repeats the same value and period. The answer is right; its citation drifts forward by two years.
          </li>
          <li>
            <strong>Verifier scope.</strong> <code>verify</code> checks that the cited filing contains the value, not
            that the cited row is the evidence row.
          </li>
        </ul>

        <p>
          Nothing in that environment knows the expected answer. The failures are produced by the interaction of the
          model&rsquo;s choices and the conditions. In replay mode a deterministic scripted model stands in for a live
          model so the fixtures run offline and identically; the harness also accepts a real model. That scripted model
          is a convenience for the lab, not a claim that production systems are deterministic. Treat it as a fixture:
          it lets us test the harness and the oracle before we let a stochastic system loose inside them.
        </p>

        <p>
          The same discipline applies to flaw detection. Spans carry facts — attempt numbers, status codes, cache
          markers, accession comparisons — and nothing else. No span is stamped with a flaw name. Detectors run after
          the trial and derive signatures from those facts. If a detector mistakenly flagged a healthy run, the bug is
          in the detector, not hidden inside the agent&rsquo;s own self-report. That separation is what lets you trust an
          evidence trail.
        </p>

        <h2>
          <span className="num">07 · Grade the grader</span>
          Your oracle is a test subject too
        </h2>

        <p>
          Every eval eventually reaches the same moment: the verifier says 11 out of 11, and someone asks how you know
          the verifier is right. The answer is to treat the verifier as a system under test.
        </p>

        <p>
          First, score it against known labels. The attempt page replays every public question against the seeded
          environment and gives you eleven recorded attempts — eight straightforward answers, two unanswerable prompts,
          one baited premise. Six fail the public label and five pass. Your verifier returns a verdict for each; the
          page shows a confusion matrix: correct passes, false passes (it said pass where the label fails), missed
          passes, and errors. Accuracy alone is not the point. A verifier that says &ldquo;fail&rdquo; to everything
          catches every bad answer and misses every good one.
        </p>

        <p>
          Second, look for the cheapest wrong answer that passes your verifier. This is the gaming question, and it is
          the one most eval write-ups skip. If your check only asks whether a citation exists, a hallucinated filing
          number with the right shape might pass. If it checks that the value appears in the cited document, a
          comparative row from a later filing passes — exactly the net income defect. Write the adversarial answer
          down and turn it into a test.
        </p>

        <p>
          Third, look for the correct answer your verifier wrongly fails. An answer phrased differently, a valid
          citation in another form, an abstention with a clear reason — a brittle oracle punishes them. False alarms
          are how teams learn to ignore the eval.
        </p>

        <p>
          Finally, keep a sealed ring. Public labels ship to the browser so learners can score their verifiers and
          iterate. That means anyone can read them in DevTools; a public label is not hidden, no matter how the UI is
          styled. The real test of generalisation is the held-out split whose labels stay on the server. In this
          project, the split is deterministic: demo questions stay in the public seed, and a fixed share of the rest
          goes to held-out. The browser can ask the server to grade a candidate answer for a held-out question, but
          the response is a verdict and a failing layer — never the expected value, the accession, or the label. The
          trust boundary is not a styling choice.
        </p>

        <div className="essay-cta">
          <h3>The verifier editor is the lab</h3>
          <p>
            In the attempt, write JavaScript that runs in a Web Worker over all eleven public recorded attempts. The
            starter says every answered attempt passes — it scores 4/11. The worker never receives the label verdict;
            scoring happens outside it. Try to reach 11/11, then ask what your perfect score still misses.
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/attempts/oracle-problem">
              Open the verifier editor →
            </Link>
            <Link className="btn btn-ghost" href="/diagrams/06-golden-set-splits.html">
              See the golden-set rings
            </Link>
          </div>
        </div>

        <h2>
          <span className="num">08 · What to do on Monday</span>
          Seven moves that survive contact with a real eval
        </h2>

        <ol>
          <li>
            <strong>Write the oracle&rsquo;s exact question in one sentence before choosing a tool.</strong> &ldquo;Does
            the cited document contain the value?&rdquo; and &ldquo;Is the cited row the evidence row?&rdquo; sound like
            the same test. They are not.
          </li>
          <li>
            <strong>Derive labels from source with code, and test the derivation.</strong> The golden set is itself a
            system under test.
          </li>
          <li>
            <strong>Prefer deterministic checks where ground truth is machine-readable.</strong> Values, units,
            periods, accessions and structural constraints are cheap and stable. Use a rubric or judge where the
            output space is genuinely open, and then grade the judge.
          </li>
          <li>
            <strong>Grade in layers and report the failing layer.</strong> Correctness, provenance, abstention,
            trajectory, budget, regression. A single scalar hides which property broke.
          </li>
          <li>
            <strong>Keep a sealed ring.</strong> Public labels are training wheels. The held-out labels stay
            server-side, and grading them returns a verdict, not the answer key.
          </li>
          <li>
            <strong>Grade the grader.</strong> Confusion matrix, cheapest cheating answer, most likely false alarm.
            Repeat whenever the verifier changes.
          </li>
          <li>
            <strong>Keep outcome labels and trace findings separate.</strong> A correct answer that retried four times
            is a finding, not a passing grade to celebrate.
          </li>
        </ol>

        <p>
          None of this requires abandoning the QE mindset. It requires extending it. You already ask whether a test can
          fail for the wrong reason. Now the oracle itself can be wrong in ways that look like success. The discipline
          is the same discipline: name the property, build the check, look for the counterexample, keep the evidence.
        </p>

        <div className="code-holder coach-prompt-block">
          <span className="label">Prompt for your agent · eval-tutor</span>
          <pre className="code">{COACH_PROMPT}</pre>
          <CopyButton text={COACH_PROMPT} label="Copy prompt" className="btn btn-ghost copy-float" />
        </div>

        <div className="question">
          <span className="label">The question to leave with</span>
          <p>
            When your grader says an answer is correct, <em>what exactly did it verify — and what did it let through?</em>
          </p>
        </div>

        <div className="essay-cta">
          <h3>Now prove it in the attempt</h3>
          <p>
            Thirty minutes, no install. Predict the three verdicts before you see the spans. Then write a verifier
            against eleven recorded attempts and file the finding that survives your own checks.
          </p>
          <div className="actions">
            <Link className="btn btn-primary" href="/attempts/oracle-problem">
              Start the attempt →
            </Link>
            <Link className="btn" href="/skills/eval-tutor">
              Get the eval-tutor skill
            </Link>
            <a className="btn btn-ghost" href="/diagrams/03-eval-pyramid.html">
              The six-layer pyramid
            </a>
          </div>
        </div>
      </article>

      <SiteFooter />
    </main>
  );
}
