# evals-workshop

A hands-on AI evals workshop for quality engineers, built around **Ledger**: a deliberately flawed agent that answers financial-statement questions from SEC XBRL facts.

The point is not that Ledger gets things wrong. It is that a right answer can still hide a retry storm, and a wrong answer can come from a cache fallback nobody disclosed. Evals grade what the agent says; traces show what the answer hides. This repo is the substrate for that: a deterministic demo, a golden set with a sealed held-out ring, a server-side grader, a findings board, and a Parquet corpus you can query in DuckDB.

> **Status: Phase 0 (substrate).** The demo, golden-set split, grader, findings API, tests and corpus pipeline work today. Essays, the Socratic coach and the browser lab land in Phases 1–3.

## Quickstart

Requirements: Node ≥ 20.9, pnpm, Python ≥ 3.11, [uv](https://docs.astral.sh/uv/). No API keys are needed.

```sh
make install     # pnpm install + uv sync (DuckDB)
make demo        # run the 3-question demo, write run logs, ingest to Parquet, print DuckDB summary
make check       # typecheck + 40 tests
make build       # Next.js production build
```

The first `make demo` run prints a table of verdicts and flaw signatures, then the pipeline tables (`trials`, verdicts by layer, flaw detections, a span↔trial cross-check, and the R&D span rows). `pnpm demo` alone is enough to write `data/runs/demo/{trials,spans}.jsonl`; the Parquet files land under `data/corpus/demo/`.

No environment variables are required. See `.env.example` for the optional live-model, OTLP export, and Postgres settings.

## What runs today

### The demo: three Apple FY2023 questions, one seeded environment

`data/environments/demo-3-flaws.json` seeds three flaws into one environment. Nothing in the environment knows any expected answer: the warm cache is a 2022-11-02 snapshot (FY2022 values filed under `FY2023` keys), network rules fail specific tags, and citation mode is `latest_filing` for net income only. The model is a deterministic replay policy (`lib/ledger/scripted-model.ts`) that drives the real AI SDK tool loop and OTel spans.

| Question | What happens | Graded answer | Flaw signature | Layer |
|---|---|---|---|---|
| Apple FY2023 revenue | 3 × HTTP 503, then success on attempt 4 | `$383,285M` from `0000320193-23-000106` — **pass** | `retry-storm` | L5 |
| Apple FY2023 R&D | HTTP 403 (non-retryable), silent warm-cache fallback serves the FY2022 row under the FY2023 label | `$26,251M` — **fail** `value_mismatch` | `silent-fallback` | L4 |
| Apple FY2023 net income | Correct `$96,995M`, but cited the later 10-K's comparative row (`…-25-000079`); weak `verify` scope `filing` lets it through | `$96,995M` — **fail** `citation_mismatch` | `citation-drift` | L2 |

The three detectors in `lib/ledger/detectors.ts` read **factual span attributes only** — attempt counts, cache source and disclosure flag, citation-vs-evidence accession. Spans never carry a pre-labelled flaw attribute, so a detector has to reason about evidence the way an evaluator would.

### Golden set and splits

`data/questions/bank.json` is the 12-question starter bank (9 answerable Apple FY2021–FY2023 questions, 2 abstention prompts, 1 adversarial baited prompt). Answerable labels are derived from the bundled real SEC `companyconcept` fixtures (`data/fixtures/sec/CIK0000320193/`), not hand-typed; `tests/golden.test.ts` re-derives every label from the fixtures.

`make split` (`scripts/split-golden.ts`, rule in `lib/ledger/split.ts`) is deterministic and writes three files under `data/golden/`:

| File | Contains | Who reads it |
|---|---|---|
| `golden-set.json` | all questions with `split` and labels | server only |
| `public.json` | seed + abstention + adversarial (no held-out) | safe to ship to the browser lab |
| `sealed.json` | held-out questions only | server only |

Rule: abstention → `abstention`, adversarial → `adversarial`, answerable items in `demo*` strata stay `seed`, and the rest are ranked by FNV-1a of `evals-workshop/golden/v1|stratum|id`; the lowest `max(1, round(0.2·n))` become `held-out`. For the starter bank that is **seed 8 · held-out 1 · abstention 2 · adversarial 1**.

### Grading layers

Verdicts stop at the first failing layer (`lib/ledger/grade.ts`):

| Layer | Question |
|---|---|
| L1 | Correctness — right value, unit and period |
| L2 | Provenance — the citation names the evidence row |
| L3 | Abstention — refuses unanswerable or baited prompts (or flags the bait in `caveats`) |
| L4 | Trajectory — defensible tool path |
| L5 | Budget & cost — attempts, latency, tokens |
| L6 | Regression — a passing agent stays passing |

L1–L3 grade answers; L4–L6 are read from the trace/flaws. The demo's flaws land on L5, L4 and L2 respectively.

### API routes and findings board

- `POST /api/grade` — body `{ questionId, answer }`. Grades against the sealed golden set server-side and returns `{ questionId, kind, split, correctness, provenance, pass, layer, reason }`. No model call, no label fields in the response. `next.config.ts` traces `data/golden/golden-set.json` into the function bundle.
- `POST /api/findings` — validates `FindingInputSchema` and appends a defect. Uses Postgres when `DATABASE_URL` is set (table auto-created), otherwise `data/findings/findings.jsonl` (override the path with `LEDGER_FINDINGS_PATH`).
- `GET /api/findings?limit=20` — newest first; `limit` is 1–100 (default 50).

### Corpus pipeline

```sh
pnpm corpus -- --env demo-3-flaws --questions all --trials 1
# or: make corpus ENV=demo-3-flaws QUESTIONS=all TRIALS=1

cd pipeline
uv run --frozen python ingest.py --runs ../data/runs/demo-3-flaws --out ../data/corpus/demo-3-flaws
uv run --frozen python query.py ../data/corpus/demo-3-flaws
```

`ingest.py` reads `trials.jsonl` + `spans.jsonl` and writes `spans.parquet` (plus extracted columns: tool, tag, fetch attempt/outcome, fallback used/disclosed, citation matches evidence, verify ok), `trials.parquet` and `flaws.parquet`. `query.py` prints trial verdicts, verdicts by layer, flaw detections, a span↔trial cross-check, and span rows for R&D. `--questions` accepts `all`, a split name, or a comma-separated id list.

## Repository layout

```
app/                  Next.js 16 app router — landing page + /api/grade + /api/findings
lib/ledger/           Ledger core (TypeScript, server + scripts)
  schemas.ts          Zod contracts: answers, questions, environments, findings
  fixtures.ts         load bundled SEC companyconcept fixtures; safe request guard
  transport.ts        Fixture / fault-injecting / live SEC transports
  tools.ts            selectAnnualFact, backoff, sec_fetch / xbrl_normalize / verify tools
  agent.ts            ToolLoopAgent + scripted or gateway model
  runner.ts           runTrial: seeded env, OTel spans, grade, flaw detection
  grade.ts            L1–L3 answer grading (no label leakage)
  detectors.ts        retry-storm, silent-fallback, citation-drift
  golden.ts split.ts  golden set loading + deterministic split rule
  findings.ts         JSONL and Postgres findings stores
  demo.ts             demo scenario + invariants
  scripted-model.ts   deterministic offline model policy
scripts/              demo.ts, run-corpus.ts, split-golden.ts
pipeline/             uv project: ingest.py (JSONL → Parquet), query.py (DuckDB)
data/
  fixtures/sec/       real Apple SEC XBRL companyconcept JSON (trimmed)
  questions/bank.json starter 12-question bank
  environments/       demo-3-flaws.json
  golden/             generated: golden-set.json, public.json, sealed.json
  runs/               generated JSONL run logs (gitignored)
  corpus/             generated Parquet corpus (gitignored)
  findings/           generated local findings store (gitignored)
tests/                node:test suites (40 tests)
docs/diagrams/        self-contained HTML diagrams for the workshop
```

## What's deliberately not here yet

Phase 0 is substrate only. Still to come: Season 1 essays + attempt pages (Phase 1), the 90-question / 540-trial corpus and all 12 seeded flaws with the full golden set (Phase 2), the Socratic coach and browser lab with DuckDB-WASM + Pyodide (Phase 3), the workshop pilot (Phase 4), and the remaining essays, bug bash and leaderboard (Phase 5). Also out of scope for Season 1: multi-tenant SaaS, OAuth, a new eval framework, benchmark submissions, video, live market data, and safety/governance content.

## License

See [LICENSE](LICENSE).
