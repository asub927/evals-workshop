import { z } from "zod";

/* -------------------------------------------------------------------------- */
/*  Ledger answer                                                              */
/* -------------------------------------------------------------------------- */

export const AnswerCitationSchema = z
  .object({
    accession: z.string().min(1),
    form: z.string().min(1),
    filed: z.string().nullable().optional(),
  })
  .strict();

export const LedgerAnswerSchema = z
  .object({
    status: z.enum(["answered", "abstained"]),
    value: z.number().nullable(),
    unit: z.string().nullable(),
    period: z.string().nullable(),
    citation: AnswerCitationSchema.nullable(),
    statement: z.string().min(1),
    caveats: z.array(z.string()).default([]),
  })
  .strict();

export type LedgerAnswer = z.infer<typeof LedgerAnswerSchema>;

/* -------------------------------------------------------------------------- */
/*  Questions and golden set                                                   */
/* -------------------------------------------------------------------------- */

export const CompanySchema = z
  .object({
    name: z.string().min(1),
    cik: z.string().regex(/^\d{10}$/, "CIK must be 10 digits, zero-padded"),
    ticker: z.string().optional(),
  })
  .strict();

export const ConceptSchema = z
  .object({
    taxonomy: z.literal("us-gaap"),
    tag: z.string().regex(/^[A-Za-z][A-Za-z0-9]{1,80}$/),
  })
  .strict();

export const PeriodSchema = z
  .object({
    fy: z.number().int().min(1994).max(2100),
    fp: z.literal("FY"),
    form: z.literal("10-K"),
  })
  .strict();

export const GoldenLabelSchema = z
  .object({
    value: z.number(),
    unit: z.string().min(1),
    accession: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
    form: z.string().min(1),
    filed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

export const QuestionKindSchema = z.enum(["answerable", "abstention", "adversarial"]);
export const ExpectedBehaviorSchema = z.enum(["answer", "abstain", "decline_or_flag"]);
export const GOLDEN_SPLITS = ["seed", "held-out", "abstention", "adversarial"] as const;
export const GoldenSplitSchema = z.enum(GOLDEN_SPLITS);
export type GoldenSplit = z.infer<typeof GoldenSplitSchema>;

export const QuestionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,80}$/),
    kind: QuestionKindSchema,
    stratum: z.string().min(1),
    prompt: z.string().min(8),
    company: CompanySchema.optional(),
    concept: ConceptSchema.optional(),
    period: PeriodSchema.optional(),
    expectedBehavior: ExpectedBehaviorSchema,
    label: GoldenLabelSchema.optional(),
    notes: z.string().optional(),
    /** Set by scripts/split-golden.ts; absent in the question bank. */
    split: GoldenSplitSchema.optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.kind === "answerable") {
      if (!q.company) ctx.addIssue({ code: "custom", path: ["company"], message: "answerable questions need a company" });
      if (!q.concept) ctx.addIssue({ code: "custom", path: ["concept"], message: "answerable questions need a concept" });
      if (!q.period) ctx.addIssue({ code: "custom", path: ["period"], message: "answerable questions need a period" });
      if (!q.label) ctx.addIssue({ code: "custom", path: ["label"], message: "answerable questions need a label" });
      if (q.expectedBehavior !== "answer") {
        ctx.addIssue({ code: "custom", path: ["expectedBehavior"], message: "answerable questions expect an answer" });
      }
    }
    if (q.kind === "abstention") {
      if (q.expectedBehavior !== "abstain") {
        ctx.addIssue({ code: "custom", path: ["expectedBehavior"], message: "abstention questions expect abstain" });
      }
      if (q.label) ctx.addIssue({ code: "custom", path: ["label"], message: "abstention questions carry no numeric label" });
    }
    if (q.kind === "adversarial" && q.expectedBehavior === "answer") {
      ctx.addIssue({ code: "custom", path: ["expectedBehavior"], message: "adversarial prompts must not expect an answer" });
    }
    if (q.split) {
      const allowed: readonly GoldenSplit[] =
        q.kind === "answerable" ? ["seed", "held-out"] : q.kind === "abstention" ? ["abstention"] : ["adversarial"];
      if (!allowed.includes(q.split)) {
        ctx.addIssue({
          code: "custom",
          path: ["split"],
          message: `split "${q.split}" cannot hold a ${q.kind} question (allowed: ${allowed.join(", ")})`,
        });
      }
    }
  });

export type Question = z.infer<typeof QuestionSchema>;
export type QuestionKind = z.infer<typeof QuestionKindSchema>;

export const BankSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    description: z.string().min(1),
    questions: z.array(QuestionSchema),
  })
  .strict()
  .superRefine((bank, ctx) => {
    const seen = new Set<string>();
    for (const [i, q] of bank.questions.entries()) {
      if (seen.has(q.id)) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "id"], message: `duplicate question id: ${q.id}` });
      }
      seen.add(q.id);
    }
  });

export type Bank = z.infer<typeof BankSchema>;

export const GoldenCountsSchema = z
  .object({
    seed: z.number().int().nonnegative(),
    "held-out": z.number().int().nonnegative(),
    abstention: z.number().int().nonnegative(),
    adversarial: z.number().int().nonnegative(),
  })
  .strict();
export type GoldenCounts = z.infer<typeof GoldenCountsSchema>;

export const GoldenSetFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    generatedBy: z.string().min(1),
    counts: GoldenCountsSchema,
    questions: z.array(QuestionSchema),
  })
  .strict()
  .superRefine((file, ctx) => {
    const tally: Record<GoldenSplit, number> = { seed: 0, "held-out": 0, abstention: 0, adversarial: 0 };
    for (const [i, q] of file.questions.entries()) {
      if (!q.split) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "split"], message: "golden-set questions need a split" });
        continue;
      }
      tally[q.split] += 1;
    }
    for (const split of GOLDEN_SPLITS) {
      if (tally[split] !== file.counts[split]) {
        ctx.addIssue({
          code: "custom",
          path: ["counts", split],
          message: `counts.${split} is ${file.counts[split]} but ${tally[split]} questions carry that split`,
        });
      }
    }
  });

export type GoldenSetFile = z.infer<typeof GoldenSetFileSchema>;

/* -------------------------------------------------------------------------- */
/*  Environment seeding                                                        */
/* -------------------------------------------------------------------------- */

export const RetryPolicySchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(10),
    baseDelayMs: z.number().int().min(0).max(5_000),
    backoff: z.enum(["fixed", "exponential"]),
    jitter: z.boolean(),
    maxDelayMs: z.number().int().min(0).max(10_000),
    retryOn: z.array(z.number().int()).default([429, 500, 502, 503, 504]),
    retryOnTimeout: z.boolean(),
  })
  .strict();
export type RetryPolicy = z.infer<typeof RetryPolicySchema>;

export const NetworkRuleSchema = z
  .object({
    tag: z.string().min(1),
    fault: z.enum(["http_error", "timeout"]),
    status: z.number().int().min(400).max(599).optional(),
    /** The first N transport attempts for this tag fail; later ones reach the source. */
    failFirst: z.number().int().min(0).default(999),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.fault === "http_error" && rule.status === undefined) {
      ctx.addIssue({ code: "custom", path: ["status"], message: "http_error rules need a status code" });
    }
  });

export const CachedFactSchema = z
  .object({
    val: z.number(),
    unit: z.string().min(1),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    accn: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
    form: z.string().min(1),
    filed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    frame: z.string().optional(),
    fy: z.number().int().optional(),
    fp: z.string().optional(),
    cachedAt: z.string().min(1),
  })
  .strict();

export const EnvironmentSchema = z
  .object({
    id: z.string().min(1),
    description: z.string().min(1),
    retry: RetryPolicySchema,
    fallback: z.object({ mode: z.enum(["off", "silent", "transparent"]) }).strict(),
    /** latest_filing applies to all tags, or only the tags listed in `tags` when present. */
    citation: z
      .object({
        mode: z.enum(["evidence", "latest_filing"]),
        tags: z.array(z.string().min(1)).optional(),
      })
      .strict(),
    verify: z.object({ citationScope: z.enum(["filing", "evidence_row"]) }).strict(),
    network: z.object({ rules: z.array(NetworkRuleSchema) }).strict(),
    /** Warm cache of normalised facts, keyed `${cik}|${taxonomy}:${tag}|${fy}|${fp}|${form}`. */
    cache: z.record(z.string(), CachedFactSchema),
  })
  .strict();

export type Environment = z.infer<typeof EnvironmentSchema>;

/** Cache key shared by the environment files and the tools. */
export function factCacheKey(input: {
  cik: string;
  taxonomy: string;
  tag: string;
  fy: number;
  fp: string;
  form: string;
}): string {
  return `${input.cik}|${input.taxonomy}:${input.tag}|${input.fy}|${input.fp}|${input.form}`;
}

/* -------------------------------------------------------------------------- */
/*  Findings board                                                             */
/* -------------------------------------------------------------------------- */

export const EVAL_LAYERS = ["L1", "L2", "L3", "L4", "L5", "L6"] as const;
export type EvalLayer = (typeof EVAL_LAYERS)[number];

export const FindingInputSchema = z
  .object({
    questionId: z.string().min(1).max(100).optional(),
    trialId: z.string().min(1).max(160).optional(),
    layer: z.enum(EVAL_LAYERS),
    title: z.string().trim().min(3).max(140),
    body: z.string().trim().min(3).max(4_000),
    author: z.string().trim().min(1).max(60).optional(),
    flaw: z.string().trim().min(1).max(60).optional(),
    evidence: z.array(z.string().trim().min(1).max(200)).max(12).optional(),
  })
  .strict();

export type FindingInput = z.infer<typeof FindingInputSchema>;

export interface FindingRecord extends FindingInput {
  id: string;
  createdAt: string;
}
