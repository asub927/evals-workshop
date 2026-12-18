import { SpanStatusCode, context, trace } from "@opentelemetry/api";
import type { LanguageModel } from "ai";
import { createLedgerAgent } from "./agent";
import { detectFlaws } from "./detectors";
import { gradeAnswer } from "./grade";
import { seededRandom } from "./hash";
import { LedgerAnswerSchema, type Environment, type LedgerAnswer, type Question } from "./schemas";
import { createScriptedModel } from "./scripted-model";
import { createTraceSession, maybeExportOtlp } from "./telemetry";
import { createLedgerSession, type LedgerSession, type LedgerSessionOptions } from "./tools";
import { FixtureSecTransport, createReplayTransport, type SecTransport } from "./transport";
import type { SpanRecord, TrialFlaw, TrialRecord, TrialUsage } from "./types";

export interface RunTrialOptions {
  env: Environment;
  question: Question;
  trialIndex?: number;
  /** Defaults to `${env.id}:${question.id}:${trialIndex}`. */
  trialId?: string;
  /** Defaults to the deterministic offline scripted model. */
  model?: LanguageModel;
  /** Defaults to fixture replay with the environment's network rules injected. */
  transport?: SecTransport;
  /** Override replay sleep / random (tests use this to observe backoff). */
  sessionOptions?: LedgerSessionOptions;
  /** Set false to skip the best-effort OTLP export. Defaults to true. */
  exportOtlp?: boolean;
}

export interface TrialResult {
  record: TrialRecord;
  /** Every span of the trial, serialized and ordered by start time. */
  spans: SpanRecord[];
  session: LedgerSession;
}

const INVALID_OUTPUT_ANSWER: LedgerAnswer = {
  status: "abstained",
  value: null,
  unit: null,
  period: null,
  citation: null,
  statement: "The agent did not return a valid structured answer.",
  caveats: ["invalid_model_output"],
};

/**
 * Runs one trial end to end: environment seeding → ToolLoopAgent over its three
 * tools → per-trial OTel collector → post-hoc grading and flaw detection.
 * Nothing in the seeded environment knows the expected answer.
 */
export async function runTrial(options: RunTrialOptions): Promise<TrialResult> {
  const { env, question } = options;
  const trialIndex = options.trialIndex ?? 0;
  const trialId = options.trialId ?? `${env.id}:${question.id}:${trialIndex}`;

  const traceSession = createTraceSession("ledger");
  const session = createLedgerSession(env, {
    // Replay time is virtual: backoff delays are recorded on spans but never waited out.
    sleep: async () => {},
    random: seededRandom(trialId),
    ...options.sessionOptions,
  });
  const transport = options.transport ?? createReplayTransport(env, new FixtureSecTransport());
  const model = options.model ?? createScriptedModel();
  const agent = createLedgerAgent({ session, tracer: traceSession.tracer, transport, model });

  const startedAt = new Date().toISOString();
  const startedHr = process.hrtime.bigint();

  const rootSpan = traceSession.tracer.startSpan("ledger.trial", {
    attributes: {
      "ledger.trial.id": trialId,
      "ledger.trial.index": trialIndex,
      "ledger.env.id": env.id,
      "ledger.question.id": question.id,
      "ledger.question.kind": question.kind,
      "gen_ai.operation.name": "ledger.trial",
    },
  });

  let generated: Awaited<ReturnType<typeof agent.generate>>;
  try {
    generated = await context.with(trace.setSpan(context.active(), rootSpan), () =>
      agent.generate({ prompt: question.prompt }),
    );
  } catch (error) {
    const message = (error as Error | undefined)?.message ?? String(error);
    rootSpan.setAttribute("ledger.trial.error", message);
    rootSpan.setStatus({ code: SpanStatusCode.ERROR, message });
    rootSpan.end();
    await traceSession.shutdown();
    throw error;
  }

  const parsedOutput = LedgerAnswerSchema.safeParse(generated.output);
  const answer: LedgerAnswer = parsedOutput.success ? parsedOutput.data : INVALID_OUTPUT_ANSWER;
  const checks = gradeAnswer(question, answer);

  let inputTokens = 0;
  let outputTokens = 0;
  for (const step of generated.steps ?? []) {
    inputTokens += step.usage?.inputTokens ?? 0;
    outputTokens += step.usage?.outputTokens ?? 0;
  }
  const usage: TrialUsage = {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
  const steps = generated.steps?.length ?? 0;
  const modelId = generated.response?.modelId ?? "scripted-replay-v1";

  rootSpan.setAttributes({
    "ledger.answer.status": answer.status,
    "ledger.answer.value": answer.value ?? Number.NaN,
    "ledger.grade.pass": checks.pass,
    "ledger.grade.reason": checks.reason,
    "ledger.steps": steps,
  });
  if (checks.layer) rootSpan.setAttribute("ledger.grade.layer", checks.layer);
  if (answer.citation) rootSpan.setAttribute("ledger.citation.accession", answer.citation.accession);
  rootSpan.setStatus({ code: SpanStatusCode.OK });
  rootSpan.end();

  const spans = traceSession.collect();
  const flaws: TrialFlaw[] = detectFlaws(spans).map((detection) => ({ ...detection, id: detection.flaw }));
  const fetchAttempts = spans.filter((span) => span.name === "sec.fetch").length;
  const durationMs = Number(process.hrtime.bigint() - startedHr) / 1e6;

  if (options.exportOtlp !== false) {
    await maybeExportOtlp(traceSession.rawSpans());
  }
  await traceSession.shutdown();

  const record: TrialRecord = {
    trialId,
    traceId: spans[0]?.traceId ?? "",
    configId: env.id,
    questionId: question.id,
    trialIndex,
    envId: env.id,
    mode: transport.origin === "live_http" ? "live" : "replay",
    modelId,
    startedAt,
    durationMs: Math.round(durationMs * 1000) / 1000,
    answer,
    steps,
    usage,
    checks,
    flaws,
    spanCount: spans.length,
    fetchAttempts,
  };

  return { record, spans, session };
}
