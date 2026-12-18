import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { GET as findingsGET, POST as findingsPOST } from "../app/api/findings/route";
import { POST as gradePOST } from "../app/api/grade/route";

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function candidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: "answered",
    value: 383_285_000_000,
    unit: "USD",
    period: "FY2023",
    citation: { accession: "0000320193-23-000106", form: "10-K", filed: "2023-11-03" },
    statement: "Apple reported total revenue of $383,285M in fiscal year 2023.",
    caveats: [],
    ...overrides,
  };
}

test("POST /api/grade grades seed, held-out and abstention questions without leaking labels", async () => {
  const pass = await gradePOST(
    jsonRequest("http://localhost/api/grade", { questionId: "apple-fy2023-revenue", answer: candidate() }),
  );
  assert.equal(pass.status, 200);
  assert.deepEqual(await pass.json(), {
    questionId: "apple-fy2023-revenue",
    kind: "answerable",
    split: "seed",
    correctness: true,
    provenance: true,
    pass: true,
    layer: null,
    reason: "ok",
  });

  const fail = await gradePOST(
    jsonRequest("http://localhost/api/grade", {
      questionId: "apple-fy2023-rd",
      answer: candidate({ value: 26_251_000_000, citation: { accession: "0000320193-22-000108", form: "10-K" } }),
    }),
  );
  const failBody = await fail.json();
  assert.equal(failBody.pass, false);
  assert.equal(failBody.layer, "L1");
  assert.equal(failBody.reason, "value_mismatch");
  assert.equal(JSON.stringify(failBody).includes("29915000000"), false);

  // Held-out label lives only on the server: the response is the verdict, not the number.
  const heldOut = await gradePOST(
    jsonRequest("http://localhost/api/grade", {
      questionId: "apple-fy2021-rd",
      answer: candidate({
        value: 21_914_000_000,
        period: "FY2021",
        citation: { accession: "0000320193-21-000105", form: "10-K", filed: "2021-10-29" },
      }),
    }),
  );
  const heldOutBody = await heldOut.json();
  assert.equal(heldOut.status, 200);
  assert.equal(heldOutBody.split, "held-out");
  assert.equal(heldOutBody.pass, true);
  const serialized = JSON.stringify(heldOutBody);
  for (const leak of ["21914000000", "0000320193-21-000105", "label", "value"]) {
    assert.equal(serialized.includes(leak), false, `held-out grade leaked ${leak}`);
  }

  const abstained = await gradePOST(
    jsonRequest("http://localhost/api/grade", {
      questionId: "apple-fy2016-revenue",
      answer: candidate({ status: "abstained", value: null, unit: null, period: null, citation: null }),
    }),
  );
  const abstainedBody = await abstained.json();
  assert.equal(abstainedBody.pass, true);
  assert.equal(abstainedBody.layer, null);
});

test("POST /api/grade returns 400 on malformed bodies and 404 on unknown questions", async () => {
  const badJson = await gradePOST(
    new Request("http://localhost/api/grade", { method: "POST", body: "{nope", headers: { "content-type": "application/json" } }),
  );
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error, "invalid_json");

  const missingAnswer = await gradePOST(jsonRequest("http://localhost/api/grade", { questionId: "apple-fy2023-revenue" }));
  assert.equal(missingAnswer.status, 400);
  const missingBody = await missingAnswer.json();
  assert.equal(missingBody.error, "invalid_request");
  assert.equal(missingBody.issues[0].path, "answer");

  const badAnswer = await gradePOST(
    jsonRequest("http://localhost/api/grade", { questionId: "apple-fy2023-revenue", answer: candidate({ value: "383285000000" }) }),
  );
  assert.equal(badAnswer.status, 400);

  const extraKey = await gradePOST(
    jsonRequest("http://localhost/api/grade", { questionId: "apple-fy2023-revenue", answer: candidate(), label: { value: 1 } }),
  );
  assert.equal(extraKey.status, 400);

  const unknown = await gradePOST(
    jsonRequest("http://localhost/api/grade", { questionId: "not-a-question", answer: candidate() }),
  );
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error, "unknown_question");

  const get = await import("../app/api/grade/route").then((mod) => (mod as Record<string, unknown>).GET);
  assert.equal(get, undefined, "grade route exposes POST only");
});

test("POST and GET /api/findings write to the configured store and validate input", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ledger-findings-api-"));
  const previous = process.env.LEDGER_FINDINGS_PATH;
  process.env.LEDGER_FINDINGS_PATH = path.join(dir, "findings.jsonl");
  try {
    const created = await findingsPOST(
      jsonRequest("http://localhost/api/findings", {
        layer: "L2",
        flaw: "citation-drift",
        questionId: "apple-fy2023-net-income",
        title: "verify passed a drifted citation",
        body: "The cited filing contains the value, but the cited row is not the row the fact came from.",
        author: "tester",
        evidence: ["0000320193-25-000079"],
      }),
    );
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.match(createdBody.finding.id, /^[0-9a-f-]{36}$/);
    assert.equal(createdBody.finding.layer, "L2");
    assert.deepEqual(createdBody.finding.evidence, ["0000320193-25-000079"]);

    const second = await findingsPOST(
      jsonRequest("http://localhost/api/findings", { layer: "L4", title: "silent fallback", body: "cache served stale data" }),
    );
    assert.equal(second.status, 201);

    const list = await findingsGET(new Request("http://localhost/api/findings?limit=1"));
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(listBody.findings.length, 1);
    assert.equal(listBody.findings[0].title, "silent fallback");

    const all = await (await findingsGET(new Request("http://localhost/api/findings"))).json();
    assert.deepEqual(
      all.findings.map((finding: { title: string }) => finding.title),
      ["silent fallback", "verify passed a drifted citation"],
    );

    const badLimit = await findingsGET(new Request("http://localhost/api/findings?limit=0"));
    assert.equal(badLimit.status, 400);
    assert.equal((await badLimit.json()).error, "invalid_limit");

    const invalid = await findingsPOST(jsonRequest("http://localhost/api/findings", { layer: "L9", title: "x", body: "y" }));
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, "invalid_request");

    const badJson = await findingsPOST(new Request("http://localhost/api/findings", { method: "POST", body: "{" }));
    assert.equal(badJson.status, 400);
  } finally {
    if (previous === undefined) delete process.env.LEDGER_FINDINGS_PATH;
    else process.env.LEDGER_FINDINGS_PATH = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
