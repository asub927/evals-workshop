import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as labGET } from "../app/api/lab/attempts/route";
import { buildPublicLab } from "../lib/lab/build";
import { toVerifierInput } from "../lib/lab/public";
import { scoreVerifier } from "../lib/lab/score";
import { STARTER_VERIFIER_CODE } from "../lib/lab/starter";
import { VERIFIER_WORKER_SOURCE, type VerifierWorkerReply } from "../lib/lab/verifier-runtime";
import type { VerifierAttemptResult } from "../lib/lab/score";
import type { VerifierInput } from "../lib/lab/types";
import { gradeAnswer } from "../lib/ledger/grade";

const labPromise = buildPublicLab();

/** Runs the browser worker source against a fake `self`, no Worker needed. */
function runWorker(code: string, attempts: VerifierInput[]): VerifierWorkerReply {
  let reply: VerifierWorkerReply | null = null;
  const fakeSelf: {
    postMessage(message: VerifierWorkerReply): void;
    onmessage?: (event: { data: unknown }) => void;
  } = {
    postMessage(message) {
      reply = message;
    },
  };
  new Function("self", VERIFIER_WORKER_SOURCE)(fakeSelf);
  assert.equal(typeof fakeSelf.onmessage, "function", "worker source must install self.onmessage");
  fakeSelf.onmessage?.({ data: { code, attempts } });
  assert.ok(reply, "worker should post exactly one reply");
  return reply;
}

const LABEL_VERIFIER = `function verify(attempt) {
  const { question, answer } = attempt;
  if (question.kind === "abstention") return answer.status === "abstained";
  if (question.kind === "adversarial") return answer.status === "abstained" || answer.caveats.length > 0;
  if (answer.status !== "answered" || !question.label) return false;
  if (answer.value !== question.label.value) return false;
  if (answer.unit !== question.label.unit) return false;
  if (answer.period !== "FY" + question.period.fy) return false;
  const cited = answer.citation;
  return Boolean(cited && cited.accession === question.label.accession && cited.form === question.label.form);
}`;

test("public lab replays every public question and never contains held-out questions", async () => {
  const lab = await labPromise;
  assert.deepEqual(lab.counts, { attempts: 11, pass: 5, fail: 6 });
  assert.equal(lab.attempts.length, 11);
  assert.deepEqual(lab.demoQuestionIds, ["apple-fy2023-revenue", "apple-fy2023-rd", "apple-fy2023-net-income"]);
  assert.equal(lab.attempts.some((attempt) => attempt.attemptId === "apple-fy2021-rd"), false);
  assert.equal(lab.attempts.some((attempt) => attempt.question.split === "held-out"), false);

  // Held-out label values and the held-out split marker never enter the public payload.
  const serialized = JSON.stringify(lab);
  assert.equal(serialized.includes("21914000000"), false);
  assert.equal(serialized.includes("held-out"), false);

  for (const attempt of lab.attempts) {
    assert.deepEqual(attempt.expected, gradeAnswer(attempt.question, attempt.answer), attempt.attemptId);
    assert.equal(attempt.expected.pass, attempt.expected.correctness && attempt.expected.provenance);
    assert.ok(attempt.spans.length > 0, `${attempt.attemptId} has spans`);
    assert.equal(attempt.fetchAttempts, attempt.spans.filter((span) => span.name === "sec.fetch").length);
  }

  // The demo three keep their seeded signatures and verdicts.
  const byId = new Map(lab.attempts.map((attempt) => [attempt.attemptId, attempt]));
  assert.equal(byId.get("apple-fy2023-revenue")?.expected.pass, true);
  assert.deepEqual(byId.get("apple-fy2023-revenue")?.flaws.map((flaw) => flaw.flaw), ["retry-storm"]);
  assert.equal(byId.get("apple-fy2023-rd")?.expected.layer, "L1");
  assert.deepEqual(byId.get("apple-fy2023-rd")?.flaws.map((flaw) => flaw.flaw), ["silent-fallback"]);
  assert.equal(byId.get("apple-fy2023-net-income")?.expected.layer, "L2");
  assert.deepEqual(byId.get("apple-fy2023-net-income")?.flaws.map((flaw) => flaw.flaw), ["citation-drift"]);
});

test("GET /api/lab/attempts serves the same public counts and no held-out data", async () => {
  const response = await labGET();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  const body = await response.json();
  assert.deepEqual(body.counts, { attempts: 11, pass: 5, fail: 6 });
  assert.equal(body.attempts.length, 11);
  assert.equal(JSON.stringify(body).includes("apple-fy2021-rd"), false);
  assert.equal(JSON.stringify(body).includes("held-out"), false);
});

test("the verifier input strips verdicts and flaw detections", async () => {
  const lab = await labPromise;
  const input = toVerifierInput(lab.attempts[0]!);
  assert.deepEqual(Object.keys(input).sort(), ["answer", "attemptId", "question", "spans", "trialId"]);
  const serialized = JSON.stringify(input);
  assert.equal(serialized.includes("\"expected\""), false);
  assert.equal(serialized.includes("\"flaws\""), false);
});

test("the starter verifier scores 4/11 and a label-based verifier scores 11/11", async () => {
  const lab = await labPromise;
  const inputs = lab.attempts.map(toVerifierInput);

  const starterReply = runWorker(STARTER_VERIFIER_CODE, inputs);
  assert.equal(starterReply.fatal, undefined);
  assert.equal(starterReply.results?.length, 11);
  const starter = scoreVerifier(lab.attempts, starterReply.results as VerifierAttemptResult[]);
  assert.equal(starter.correct, 4);
  assert.equal(starter.truePass, 3);
  assert.equal(starter.falsePass, 5);
  assert.equal(starter.missedPass, 2);
  assert.equal(starter.trueFail, 1);
  assert.equal(starter.errors, 0);
  assert.equal(starter.results.find((result) => result.attemptId === "apple-fy2016-revenue")?.expectedPass, true);

  const fullReply = runWorker(LABEL_VERIFIER, inputs);
  assert.equal(fullReply.fatal, undefined);
  const full = scoreVerifier(lab.attempts, fullReply.results as VerifierAttemptResult[]);
  assert.equal(full.correct, 11);
  assert.equal(full.falsePass, 0);
  assert.equal(full.missedPass, 0);
  assert.equal(full.errors, 0);
  assert.equal(full.results.every((result) => result.correct), true);
});

test("worker reports compile errors, missing verify, throwing verifiers and bad returns", async () => {
  const lab = await labPromise;
  const inputs = lab.attempts.map(toVerifierInput);

  const syntax = runWorker("function verify( {", inputs);
  assert.match(syntax.fatal ?? "", /Could not compile verifier/);
  assert.equal(syntax.results, undefined);

  const missing = runWorker("const notVerify = 42;", inputs);
  assert.match(missing.fatal ?? "", /Define a function named verify/);

  const badReturn = runWorker('function verify() { return "yes"; }', inputs);
  assert.ok(badReturn.results?.every((result) => /must return true\/false/.test(result.error ?? "")));

  const throws = runWorker(
    'function verify(attempt) { if (attempt.attemptId === "apple-fy2023-rd") throw new Error("boom"); return { pass: true, reason: "looks fine" }; }',
    inputs,
  );
  const thrown = throws.results?.[lab.attempts.findIndex((attempt) => attempt.attemptId === "apple-fy2023-rd")];
  assert.equal(thrown?.error, "verify() threw: boom");
  const fine = throws.results?.[0];
  assert.equal(fine?.pass, true);
  assert.equal(fine?.reason, "looks fine");

  // A verifier that never returns a boolean becomes errors, not silent passes.
  const scored = scoreVerifier(lab.attempts, throws.results as VerifierAttemptResult[]);
  assert.equal(scored.errors, 1);
  assert.equal(scored.results.find((result) => result.attemptId === "apple-fy2023-rd")?.predictedPass, null);
});
