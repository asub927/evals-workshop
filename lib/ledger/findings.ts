import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { findingsPath } from "./paths";
import type { FindingInput, FindingRecord } from "./schemas";

export interface FindingsStore {
  add(input: FindingInput): Promise<FindingRecord>;
  /** Newest first. */
  list(limit?: number): Promise<FindingRecord[]>;
}

/** Local development store: append-only JSONL under data/findings/. */
export class JsonlFindingsStore implements FindingsStore {
  constructor(private readonly file: string = findingsPath()) {}

  async add(input: FindingInput): Promise<FindingRecord> {
    const record: FindingRecord = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    await mkdir(path.dirname(this.file), { recursive: true });
    await appendFile(this.file, `${JSON.stringify(record)}\n`, "utf8");
    return record;
  }

  async list(limit = 50): Promise<FindingRecord[]> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const records: FindingRecord[] = [];
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        records.push(JSON.parse(trimmed) as FindingRecord);
      } catch {
        // Skip a torn trailing line rather than failing the whole board.
      }
    }
    return records.slice(-limit).reverse();
  }
}

interface PgPool {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

interface PgGlobal {
  __ledgerFindingsPool?: PgPool;
  __ledgerFindingsSchema?: Promise<void>;
}

const pgGlobal = globalThis as typeof globalThis & PgGlobal;

async function getPool(connectionString: string): Promise<PgPool> {
  if (!pgGlobal.__ledgerFindingsPool) {
    const { Pool } = await import("pg");
    pgGlobal.__ledgerFindingsPool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
    }) as unknown as PgPool;
  }
  const pool = pgGlobal.__ledgerFindingsPool;
  if (!pgGlobal.__ledgerFindingsSchema) {
    pgGlobal.__ledgerFindingsSchema = pool
      .query(
        `CREATE TABLE IF NOT EXISTS findings (
           id uuid PRIMARY KEY,
           created_at timestamptz NOT NULL,
           question_id text,
           trial_id text,
           layer text NOT NULL,
           title text NOT NULL,
           body text NOT NULL,
           author text,
           flaw text,
           evidence jsonb
         )`,
      )
      .then(() => undefined)
      .catch((error) => {
        pgGlobal.__ledgerFindingsSchema = undefined;
        throw error;
      });
  }
  await pgGlobal.__ledgerFindingsSchema;
  return pool;
}

function rowToRecord(row: Record<string, unknown>): FindingRecord {
  const record: FindingRecord = {
    id: String(row.id),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    layer: row.layer as FindingRecord["layer"],
    title: String(row.title),
    body: String(row.body),
  };
  if (row.question_id != null) record.questionId = String(row.question_id);
  if (row.trial_id != null) record.trialId = String(row.trial_id);
  if (row.author != null) record.author = String(row.author);
  if (row.flaw != null) record.flaw = String(row.flaw);
  if (Array.isArray(row.evidence)) record.evidence = row.evidence.map(String);
  return record;
}

/** Production store: Postgres when DATABASE_URL is set. */
export class PostgresFindingsStore implements FindingsStore {
  constructor(private readonly connectionString: string) {}

  async add(input: FindingInput): Promise<FindingRecord> {
    const pool = await getPool(this.connectionString);
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const result = await pool.query(
      `INSERT INTO findings (id, created_at, question_id, trial_id, layer, title, body, author, flaw, evidence)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       RETURNING id, created_at, question_id, trial_id, layer, title, body, author, flaw, evidence`,
      [
        id,
        createdAt,
        input.questionId ?? null,
        input.trialId ?? null,
        input.layer,
        input.title,
        input.body,
        input.author ?? null,
        input.flaw ?? null,
        input.evidence ? JSON.stringify(input.evidence) : null,
      ],
    );
    return rowToRecord(result.rows[0] ?? {});
  }

  async list(limit = 50): Promise<FindingRecord[]> {
    const pool = await getPool(this.connectionString);
    const result = await pool.query(
      `SELECT id, created_at, question_id, trial_id, layer, title, body, author, flaw, evidence
       FROM findings ORDER BY created_at DESC, id DESC LIMIT $1`,
      [limit],
    );
    return result.rows.map(rowToRecord);
  }
}

interface BlobModule {
  put(
    pathname: string,
    body: string,
    options: { access: "private" | "public"; addRandomSuffix?: boolean; contentType?: string },
  ): Promise<{ url: string; pathname: string }>;
  list(options?: { prefix?: string; limit?: number }): Promise<{ blobs: { url: string; pathname: string; uploadedAt: Date }[] }>;
  get(url: string, options: { access: "private" | "public" }): Promise<{ stream: ReadableStream<Uint8Array> } | null>;
}

async function blobSdk(): Promise<BlobModule> {
  return (await import("@vercel/blob")) as unknown as BlobModule;
}

/**
 * Production pilot store: one private Vercel Blob per finding. Uses
 * BLOB_READ_WRITE_TOKEN (set when the `evals-findings` store is connected).
 */
export class BlobFindingsStore implements FindingsStore {
  async add(input: FindingInput): Promise<FindingRecord> {
    const record: FindingRecord = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    const stamp = record.createdAt.replace(/[:.]/g, "-");
    const { put } = await blobSdk();
    await put(`findings/${stamp}-${record.id}.json`, JSON.stringify(record), {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
    });
    return record;
  }

  async list(limit = 50): Promise<FindingRecord[]> {
    const { list, get } = await blobSdk();
    const { blobs } = await list({ prefix: "findings/", limit: 1000 });
    // Pathnames begin with the ISO timestamp, so lexical descending is newest first.
    const newest = [...blobs].sort((a, b) => b.pathname.localeCompare(a.pathname)).slice(0, limit);
    const records: FindingRecord[] = [];
    for (const blob of newest) {
      const result = await get(blob.url, { access: "private" });
      if (!result) continue;
      const record = JSON.parse(await new Response(result.stream).text()) as FindingRecord;
      records.push(record);
    }
    return records;
  }
}

/** Postgres when DATABASE_URL is configured, Vercel Blob when its token is, otherwise local JSONL. */
export function getFindingsStore(): FindingsStore {
  const url = process.env.DATABASE_URL;
  if (url && url.trim().length > 0) return new PostgresFindingsStore(url);
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (blobToken && blobToken.trim().length > 0) return new BlobFindingsStore();
  return new JsonlFindingsStore();
}
