import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataPath } from "./paths";

/** Fact row as returned inside an SEC XBRL `companyconcept` payload. */
export interface SecFactRow {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed: string;
  frame?: string;
}

export interface SecConceptPayload {
  cik: number;
  taxonomy?: string;
  tag: string;
  label?: string;
  description?: string;
  entityName?: string;
  units: Record<string, SecFactRow[]>;
}

const SAFE_CIK = /^\d{10}$/;
const SAFE_TAXONOMY = /^[a-z][a-z0-9-]{1,30}$/;
const SAFE_TAG = /^[A-Za-z][A-Za-z0-9]{1,80}$/;

export function assertSafeConceptRequest(req: { cik: string; taxonomy: string; tag: string }): void {
  if (!SAFE_CIK.test(req.cik)) throw new Error(`unsafe CIK: ${JSON.stringify(req.cik)}`);
  if (!SAFE_TAXONOMY.test(req.taxonomy)) throw new Error(`unsafe taxonomy: ${JSON.stringify(req.taxonomy)}`);
  if (!SAFE_TAG.test(req.tag)) throw new Error(`unsafe tag: ${JSON.stringify(req.tag)}`);
}

export function fixtureDir(): string {
  return process.env.LEDGER_FIXTURE_DIR ?? dataPath("fixtures", "sec");
}

/** Reads a trimmed, real SEC companyconcept payload bundled for offline runs. */
export async function loadFixtureConcept(req: {
  cik: string;
  taxonomy: string;
  tag: string;
}): Promise<SecConceptPayload | null> {
  assertSafeConceptRequest(req);
  const file = path.join(fixtureDir(), `CIK${req.cik}`, `${req.tag}.json`);
  try {
    const text = await readFile(file, "utf8");
    return JSON.parse(text) as SecConceptPayload;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
