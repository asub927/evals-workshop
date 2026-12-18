import path from "node:path";

/**
 * Root of the working copy. Scripts and Next.js both run with the repo root as
 * cwd; tests can point `EVALS_WORKSHOP_ROOT` at a fixture tree.
 */
export function repoRoot(): string {
  return process.env.EVALS_WORKSHOP_ROOT ?? process.cwd();
}

/** Data directory (`data/`), overridable with `LEDGER_DATA_DIR` for tests. */
export function dataDir(): string {
  return process.env.LEDGER_DATA_DIR ?? path.join(repoRoot(), "data");
}

export function dataPath(...parts: string[]): string {
  return path.join(dataDir(), ...parts);
}

export function goldenDir(): string {
  return process.env.LEDGER_GOLDEN_DIR ?? dataPath("golden");
}

export function findingsPath(): string {
  return process.env.LEDGER_FINDINGS_PATH ?? dataPath("findings", "findings.jsonl");
}
