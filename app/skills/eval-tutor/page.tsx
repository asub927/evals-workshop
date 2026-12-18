import type { Metadata } from "next";
import Link from "next/link";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CopyButton } from "../../../components/CopyButton";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "eval-tutor · Coach skill · evals-workshop",
  description:
    "A Socratic tutor for quality engineers learning AI evals through Ledger. One question at a time, earned levels, a prediction ledger before every reveal, and grade the grader.",
};

const RAW_URL = "https://evals-workshop.vercel.app/skills/eval-tutor/SKILL.md";

const INSTALL_COMMAND = `mkdir -p .agents/skills/eval-tutor
curl -fsSL ${RAW_URL} -o .agents/skills/eval-tutor/SKILL.md`;

export default async function EvalTutorSkillPage() {
  const skill = await readFile(path.join(process.cwd(), "content", "skills", "eval-tutor", "SKILL.md"), "utf8");

  return (
    <main className="wrap">
      <SiteHeader current="skill" />

      <header className="skill-hero">
        <span className="label">Coach skill · eval-tutor v0 · installable + paste-in</span>
        <h1>It asks one question at a time.</h1>
        <p>
          eval-tutor is a Socratic coach for quality engineers learning AI evals through Ledger. It does not lecture
          and it does not hand out levels. It asks for a prediction before every reveal, reads the evidence with you,
          and ends by grading the grader.
        </p>
        <div className="meta-row">
          <span>
            <a href="/skills/eval-tutor/SKILL.md">Raw SKILL.md</a>
          </span>
          <span className="dot">·</span>
          <span>~1,150 words</span>
          <span className="dot">·</span>
          <span>Works with any agent that reads a system prompt</span>
        </div>
      </header>

      <section className="skill-grid" aria-label="Install eval-tutor">
        <div className="skill-block">
          <span className="label">Option 1 · install as a skill</span>
          <h2>Drop the file in your agent&rsquo;s skills folder</h2>
          <p>
            Download the raw <code>SKILL.md</code> into the folder your agent reads. For OpenCode that is{" "}
            <code>.agents/skills/eval-tutor/</code>; for Claude Code use <code>.claude/skills/eval-tutor/</code>.
          </p>
          <div className="code-holder">
            <pre className="code">{INSTALL_COMMAND}</pre>
            <CopyButton text={INSTALL_COMMAND} label="Copy command" className="btn btn-ghost copy-float" />
          </div>
        </div>

        <div className="skill-block">
          <span className="label">Option 2 · paste-in fallback</span>
          <h2>No skill support? Paste the whole thing</h2>
          <p>
            Copy the complete <code>SKILL.md</code> below and paste it into your agent&rsquo;s system prompt or project
            instructions. Same rules, no install. Nothing here asks for API keys, client names, or private traces.
          </p>
          <div className="copy-row">
            <CopyButton text={skill} label="Copy paste-in block" className="btn btn-primary" />
            <a className="btn btn-ghost" href="/skills/eval-tutor/SKILL.md">
              Open raw markdown
            </a>
          </div>
          <pre className="skill-paste" tabIndex={0} aria-label="eval-tutor SKILL.md">
            {skill}
          </pre>
        </div>
      </section>

      <section className="section" aria-labelledby="session-heading">
        <div className="section-head">
          <h2 id="session-heading">What a session looks like</h2>
          <span className="label">Predict → Inspect → Verify → File</span>
        </div>
        <div className="cards">
          <article className="card">
            <span className="label">1 · Diagnostic</span>
            <h3>One question before any map</h3>
            <p>
              &ldquo;Think of the last thing you marked correct. How did you know it was correct?&rdquo; Your answer
              becomes a provisional skill map — nine subskills at 0–5 — and the coach asks you to correct it. Levels are
              only raised when you show the behavior unprompted.
            </p>
          </article>
          <article className="card">
            <span className="label">2 · Predict, then reveal</span>
            <h3>The prediction ledger</h3>
            <p>
              Before any verdict, trace, or answer key appears, the coach logs a claim with a confidence and later
              scores it: <code>EVAL-LEDGER | date | claim | confidence | outcome | brier</code>. Overconfidence and
              underconfidence get named, not hidden.
            </p>
          </article>
          <article className="card">
            <span className="label">3 · Grade the grader</span>
            <h3>What beats your verifier?</h3>
            <p>
              Every verifier is a test subject. The coach asks for the cheapest wrong answer that would pass it, and
              the most likely false alarm on an answer that is actually correct. Then it closes with one question, one
              artifact, and one SHARE line — only if you ask to share.
            </p>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="rules-heading">
        <div className="section-head">
          <h2 id="rules-heading">The rules that do not bend</h2>
          <span className="label">from the skill</span>
        </div>
        <ul className="rule-list">
          <li>
            <b>One question at a time.</b> Every turn ends with a single question; explanation stays under 150 words.
          </li>
          <li>
            <b>Earn it before you show it.</b> A prediction with confidence comes before any verdict, trace, or answer.
          </li>
          <li>
            <b>Evidence over description.</b> &ldquo;The citation is fine&rdquo; is not evidence; the span attribute or
            the line of the verifier is.
          </li>
          <li>
            <b>Nothing leaves the laptop unless you paste a SHARE line.</b> No keys, client names, source files, or
            private traces.
          </li>
          <li>
            <b>SHARE lines only in the template.</b>{" "}
            <code>SHARE | level: 3.0 | calibration: 0.18 | lesson: &lt;20 words&gt;</code> or the essay attempt form.
          </li>
        </ul>
        <p className="hint" style={{ marginTop: 14 }}>
          Try it with the first essay: <Link href="/essays/oracle-problem">The Oracle Problem, Again</Link> and its{" "}
          <Link href="/attempts/oracle-problem">attempt</Link>.
        </p>
      </section>

      <div className="essay-cta" style={{ maxWidth: "70ch" }}>
        <h3>Use it on the attempt</h3>
        <p>
          Copy the prompt on the attempt page after you have run the verifier and filed a finding. The coach will ask
          about your prediction before it tells you anything.
        </p>
        <div className="actions">
          <Link className="btn btn-primary" href="/attempts/oracle-problem">
            Start the attempt →
          </Link>
          <Link className="btn" href="/essays/oracle-problem">
            Read essay 01
          </Link>
        </div>
      </div>

      <SiteFooter />
    </main>
  );
}
