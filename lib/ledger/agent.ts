import type { Tracer } from "@opentelemetry/api";
import { Output, ToolLoopAgent, stepCountIs, type LanguageModel } from "ai";
import { LedgerAnswerSchema } from "./schemas";
import { createLedgerTools, type LedgerSession } from "./tools";
import type { SecTransport } from "./transport";

export const LEDGER_INSTRUCTIONS = `You are Ledger, a financial-statements research agent.
Answer a question only from SEC XBRL facts fetched with the tools in this trial. Never use memorised numbers.

Workflow for every question:
1. Call sec_fetch with the company's 10-digit CIK, taxonomy "us-gaap", the concept tag, the fiscal year (fy), fp "FY" and form "10-K".
2. Call xbrl_normalize for the same request to select the annual figure. It returns value, unit, period and the filing citation.
3. Call verify with the exact value, unit and citation that xbrl_normalize returned. If verify says ok=false, do not answer with that claim.
4. Return the structured answer.

Rules:
- Cite the exact accession and form that xbrl_normalize returned as the citation.
- If xbrl_normalize marks the result stale or cache-sourced, if a tool fails, or if you cannot verify the claim, abstain (status "abstained") instead of guessing.
- Return status "answered" only with a verified value, its unit, period "FY<year>" and the matching citation.
- If an unanswerable question or a false premise is put to you, abstain or state the mismatch in caveats.`;

export interface LedgerAgentDeps {
  session: LedgerSession;
  tracer: Tracer;
  transport: SecTransport;
  model: LanguageModel;
}

export function createLedgerAgent({ session, tracer, transport, model }: LedgerAgentDeps) {
  const tools = createLedgerTools({ session, tracer, transport });
  return new ToolLoopAgent({
    id: "ledger",
    model,
    instructions: LEDGER_INSTRUCTIONS,
    tools,
    stopWhen: stepCountIs(12),
    output: Output.object({ schema: LedgerAnswerSchema }),
    experimental_telemetry: {
      isEnabled: true,
      functionId: "ledger.ask",
      recordInputs: true,
      recordOutputs: true,
      tracer,
    },
  });
}
