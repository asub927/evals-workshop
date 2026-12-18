.PHONY: demo corpus split test typecheck build check install

PY := uv run --frozen python
RUNS := ../data/runs/demo
CORPUS := ../data/corpus/demo

install:
	pnpm install --frozen-lockfile
	cd pipeline && uv sync --frozen

# Three Apple FY2023 questions → JSONL → Parquet → DuckDB summary.
demo:
	pnpm demo
	cd pipeline && $(PY) ingest.py --runs $(RUNS) --out $(CORPUS)
	cd pipeline && $(PY) query.py $(CORPUS)

# Run the starter golden set against one environment (scaffold for Phase 2).
# Override with: make corpus ENV=... QUESTIONS=... TRIALS=...
ENV ?= demo-3-flaws
QUESTIONS ?= all
TRIALS ?= 1
corpus:
	pnpm corpus -- --env $(ENV) --questions $(QUESTIONS) --trials $(TRIALS)

split:
	pnpm split

test:
	pnpm test

typecheck:
	pnpm typecheck

build:
	pnpm build

check: typecheck test
