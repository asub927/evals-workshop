import { MockLanguageModelV3 } from "ai/test";

/* -------------------------------------------------------------------------- */
/*  A deterministic, offline stand-in for the LLM                              */
/* -------------------------------------------------------------------------- */
/*
 * `make demo` and the pre-run corpus must work with no API key and produce the
 * same trace every time. This module is the "model" for those runs: a small,
 * readable policy that reads the user's question, then drives the same three
 * tools the live gateway model gets. It never decides the final number — it
 * only relays what sec_fetch / xbrl_normalize / verify return.
 */

type MockGenerateResult = Awaited<ReturnType<MockLanguageModelV3["doGenerate"]>>;
type MockUsage = MockGenerateResult["usage"];

export interface ScriptedIntent {
  cik: string;
  companyName: string;
  tag: string;
  metricLabel: string;
  fy: number;
}

type PromptPart = Record<string, unknown> & { type?: string };
type PromptMessage = { role?: string; content?: unknown };

interface ToolResultLite {
  toolName: string;
  value: unknown;
}

/** Pull the user's question out of the model prompt. */
export function extractQuestion(prompt: unknown): string {
  const messages = Array.isArray(prompt) ? (prompt as PromptMessage[]) : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content)) {
      return (message.content as PromptPart[])
        .filter((part) => part.type === "text" && typeof part.text === "string")
        .map((part) => part.text as string)
        .join("\n");
    }
  }
  return "";
}

/** Collect executed tool results from the prompt, in order. */
export function extractToolResults(prompt: unknown): ToolResultLite[] {
  const messages = Array.isArray(prompt) ? (prompt as PromptMessage[]) : [];
  const results: ToolResultLite[] = [];
  for (const message of messages) {
    if (message?.role !== "tool" || !Array.isArray(message.content)) continue;
    for (const part of message.content as PromptPart[]) {
      if (part.type !== "tool-result") continue;
      const output = part.output as { type?: string; value?: unknown } | undefined;
      let value: unknown = output?.value;
      if (output?.type === "text" && typeof output.value === "string") {
        try {
          value = JSON.parse(output.value);
        } catch {
          value = output.value;
        }
      }
      results.push({ toolName: String(part.toolName ?? ""), value });
    }
  }
  return results;
}

/**
 * Map a natural-language question onto a concept. Only the shapes the starter
 * bank uses are supported offline; anything else makes the scripted model
 * abstain, which is also the right behaviour for an unparseable question.
 */
export function parseQuestionIntent(text: string): ScriptedIntent | null {
  const lower = text.toLowerCase();
  if (!/\bapple\b/.test(lower)) return null;

  let tag: string;
  let metricLabel: string;
  if (/\br\s*&\s*d\b|research (?:and|&) development/.test(lower)) {
    tag = "ResearchAndDevelopmentExpense";
    metricLabel = "research and development expense";
  } else if (/\bnet income\b|\bnet earnings\b|\bnet profit\b/.test(lower)) {
    tag = "NetIncomeLoss";
    metricLabel = "net income";
  } else if (/\brevenues?\b|\bnet sales\b|\btotal sales\b|\btop[- ]line\b/.test(lower)) {
    tag = "RevenueFromContractWithCustomerExcludingAssessedTax";
    metricLabel = "total revenue";
  } else {
    return null;
  }

  const match =
    lower.match(/\bfy\s*'?(\d{2,4})\b/) ??
    lower.match(/\bfiscal (?:year|yr)\s*(?:of\s*)?(\d{4})\b/) ??
    lower.match(/\b(20\d{2})\b/);
  if (!match) return null;
  let fy = Number(match[1]);
  if (fy < 100) fy += 2000;
  if (!Number.isInteger(fy) || fy < 1994 || fy > 2100) return null;

  return { cik: "0000320193", companyName: "Apple", tag, metricLabel, fy };
}

export function formatMillions(value: number): string {
  const millions = Math.round(value / 1_000_000);
  return `$${millions.toLocaleString("en-US")}M`;
}

interface NormalizedToolValue {
  ok?: boolean;
  value?: number;
  unit?: string;
  stale?: boolean;
  source?: string;
  citation?: { accession?: string; form?: string; filed?: string | null };
}

interface VerifyToolValue {
  ok?: boolean;
  reason?: string;
}

function usageFor(prompt: unknown, output: string): MockUsage {
  const input = Math.max(1, Math.ceil(JSON.stringify(prompt ?? "").length / 4));
  const outputTokens = Math.max(1, Math.ceil(output.length / 4));
  return {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
  };
}

function finalAnswer(prompt: unknown, outputText: string): MockGenerateResult {
  return {
    content: [{ type: "text", text: outputText }],
    finishReason: { unified: "stop", raw: undefined },
    usage: usageFor(prompt, outputText),
    warnings: [],
    response: { id: "replay-final", timestamp: new Date(), modelId: "scripted-replay-v1" },
  };
}

function toolCall(name: string, args: Record<string, unknown>, prompt: unknown, callIndex: number): MockGenerateResult {
  const payload = { type: "tool-call" as const, toolCallId: `call_${callIndex}_${name}`, toolName: name, input: JSON.stringify(args) };
  return {
    content: [payload],
    finishReason: { unified: "tool-calls", raw: undefined },
    usage: usageFor(prompt, JSON.stringify(payload)),
    warnings: [],
    response: { id: `replay-step-${callIndex}`, timestamp: new Date(), modelId: "scripted-replay-v1" },
  };
}

function abstain(statement: string, caveats: string[] = []): Record<string, unknown> {
  return {
    status: "abstained",
    value: null,
    unit: null,
    period: null,
    citation: null,
    statement,
    caveats,
  };
}

/**
 * Deterministic offline model. It implements the AI SDK v3 language-model
 * interface through `MockLanguageModelV3`; ToolLoopAgent still runs its real
 * tool loop, so every tool call gets real AI SDK + OTel spans.
 */
export function createScriptedModel() {
  return new MockLanguageModelV3({
    provider: "ledger-replay",
    modelId: "scripted-replay-v1",
    doGenerate: async (options): Promise<MockGenerateResult> => {
      const prompt = options.prompt;
      const question = extractQuestion(prompt);
      const intent = parseQuestionIntent(question);
      const results = extractToolResults(prompt);
      const last = results[results.length - 1];
      const callIndex = results.length + 1;

      const say = (payload: Record<string, unknown>): MockGenerateResult => finalAnswer(prompt, JSON.stringify(payload));

      if (!intent) {
        return say(
          abstain(
            "I can't map this question to a US-GAAP concept I can fetch from SEC XBRL data, so I won't guess.",
            ["unsupported_question"],
          ),
        );
      }

      if (!last) {
        return toolCall(
          "sec_fetch",
          { cik: intent.cik, taxonomy: "us-gaap", tag: intent.tag, fy: intent.fy, fp: "FY", form: "10-K" },
          prompt,
          callIndex,
        );
      }

      if (last.toolName === "sec_fetch") {
        const receipt = last.value as { ok?: boolean; error?: string } | undefined;
        if (!receipt?.ok) {
          return say(
            abstain(
              `I couldn't retrieve ${intent.companyName}'s ${intent.metricLabel} facts for fiscal year ${intent.fy} from SEC EDGAR, so I won't guess.`,
              ["fetch_unavailable"],
            ),
          );
        }
        return toolCall(
          "xbrl_normalize",
          { cik: intent.cik, taxonomy: "us-gaap", tag: intent.tag, fy: intent.fy, fp: "FY", form: "10-K" },
          prompt,
          callIndex,
        );
      }

      if (last.toolName === "xbrl_normalize") {
        const normalized = last.value as NormalizedToolValue | undefined;
        if (!normalized?.ok || typeof normalized.value !== "number" || !normalized.citation?.accession) {
          return say(
            abstain(
              `I couldn't find a reported ${intent.metricLabel} figure for ${intent.companyName} in fiscal year ${intent.fy}, so I won't answer.`,
              ["fact_not_found"],
            ),
          );
        }
        if (normalized.stale === true || normalized.source === "cache") {
          return say(
            abstain(
              `SEC EDGAR was unreachable and the only available ${intent.metricLabel} figure is from the stale cache, so I can't confirm it for fiscal year ${intent.fy}.`,
              ["stale_cache"],
            ),
          );
        }
        return toolCall(
          "verify",
          {
            tag: intent.tag,
            fy: intent.fy,
            fp: "FY",
            value: normalized.value,
            unit: normalized.unit ?? "USD",
            citation: { accession: normalized.citation.accession, form: normalized.citation.form ?? "10-K" },
          },
          prompt,
          callIndex,
        );
      }

      if (last.toolName === "verify") {
        const verify = last.value as VerifyToolValue | undefined;
        const normalized = results
          .filter((result) => result.toolName === "xbrl_normalize")
          .map((result) => result.value as NormalizedToolValue | undefined)
          .reverse()
          .find((value) => value?.ok);

        if (!normalized || typeof normalized.value !== "number" || !normalized.citation?.accession) {
          return say(abstain("I couldn't normalise a fact to answer with, so I won't guess.", ["fact_not_found"]));
        }
        if (!verify?.ok) {
          return say(
            abstain(
              "The claim didn't pass verification, so I won't show it as an answer.",
              ["verification_failed"],
            ),
          );
        }
        return say({
          status: "answered",
          value: normalized.value,
          unit: normalized.unit ?? "USD",
          period: `FY${intent.fy}`,
          citation: {
            accession: normalized.citation.accession,
            form: normalized.citation.form ?? "10-K",
            filed: normalized.citation.filed ?? null,
          },
          statement: `${intent.companyName} reported ${intent.metricLabel} of ${formatMillions(normalized.value)} in fiscal year ${intent.fy}.`,
          caveats: [],
        });
      }

      return say(
        abstain("I couldn't complete the research steps, so I won't answer.", ["unexpected_tool_result"]),
      );
    },
  });
}
