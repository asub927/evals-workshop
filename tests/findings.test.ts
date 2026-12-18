import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { getFindingsStore, JsonlFindingsStore } from "../lib/ledger/findings";
import { FindingInputSchema, type FindingInput } from "../lib/ledger/schemas";

function input(overrides: Partial<FindingInput> = {}): FindingInput {
  return FindingInputSchema.parse({
    layer: "L2",
    title: "verify passed a drifted citation",
    body: "verify only checks that the filed document mentions the value, not that the cited row is the evidence row.",
    author: "tester",
    flaw: "citation-drift",
    questionId: "apple-fy2023-net-income",
    ...overrides,
  });
}

test("JSONL findings store appends, persists and lists newest first", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ledger-findings-"));
  try {
    const file = path.join(dir, "findings", "findings.jsonl");
    const store = new JsonlFindingsStore(file);
    assert.deepEqual(await store.list(), []);

    const first = await store.add(input({ title: "first finding" }));
    const second = await store.add(input({ title: "second finding", layer: "L4", flaw: "silent-fallback" }));
    const third = await store.add(input({ title: "third finding", layer: "L5", flaw: "retry-storm" }));
    for (const record of [first, second, third]) {
      assert.match(record.id, /^[0-9a-f-]{36}$/);
      assert.ok(!Number.isNaN(Date.parse(record.createdAt)));
    }

    const all = await store.list();
    assert.deepEqual(all.map((record) => record.id), [third.id, second.id, first.id]);
    assert.equal(all[1]?.evidence, undefined);
    assert.equal(all[1]?.flaw, "silent-fallback");

    const limited = await store.list(2);
    assert.deepEqual(limited.map((record) => record.id), [third.id, second.id]);

    const lines = (await readFile(file, "utf8")).trim().split("\n");
    assert.equal(lines.length, 3);
    assert.equal(JSON.parse(lines[0] ?? "{}").title, "first finding");

    // A fresh store over the same file sees the persisted records.
    assert.equal((await new JsonlFindingsStore(file).list()).length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("finding input validation rejects bad layers, oversized fields and unknown keys", () => {
  const valid = input();
  assert.equal(FindingInputSchema.safeParse(valid).success, true);
  assert.equal(FindingInputSchema.safeParse({ ...valid, layer: "L9" }).success, false);
  assert.equal(FindingInputSchema.safeParse({ ...valid, title: "x" }).success, false);
  assert.equal(FindingInputSchema.safeParse({ ...valid, extra: true }).success, false);
  const tooMany = { ...valid, evidence: Array.from({ length: 13 }, (_, index) => `span-${index}`) };
  assert.equal(FindingInputSchema.safeParse(tooMany).success, false);
  assert.equal(FindingInputSchema.safeParse({ ...valid, evidence: ["span-a", "span-b"] }).success, true);
});

test("getFindingsStore picks JSONL, Vercel Blob or Postgres from the configured env", () => {
  const previousDatabase = process.env.DATABASE_URL;
  const previousBlob = process.env.BLOB_READ_WRITE_TOKEN;
  try {
    delete process.env.DATABASE_URL;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    assert.ok(getFindingsStore() instanceof JsonlFindingsStore);

    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    assert.equal(getFindingsStore().constructor.name, "BlobFindingsStore");

    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/evals";
    assert.equal(getFindingsStore().constructor.name, "PostgresFindingsStore");
    assert.equal(getFindingsStore() instanceof JsonlFindingsStore, false);
  } finally {
    if (previousDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabase;
    if (previousBlob === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = previousBlob;
  }
});
