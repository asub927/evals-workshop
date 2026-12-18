import { SpanStatusCode, type Span, type Tracer } from "@opentelemetry/api";
import { tool } from "ai";
import { z } from "zod";
import type { SecFactRow } from "./fixtures";
import { factCacheKey, type Environment, type RetryPolicy } from "./schemas";
import { SecTransportError, type SecTransport } from "./transport";

/* -------------------------------------------------------------------------- */
/*  Session state shared by the three tools of one trial                       */
/* -------------------------------------------------------------------------- */

export interface FallbackState {
  used: boolean;
  disclosed: boolean;
  cachedAt: string;
}

export interface FetchFailure {
  attempts: number;
  outcome: string;
  fallback: boolean;
}

export interface NormalizedEvidence {
  value: number;
  unit: string;
  start?: string;
  end: string;
  accn: string;
  form: string;
  filed: string;
  tag: string;
  fy: number;
  fp: string;
  frame?: string;
}

export interface NormalizedState {
  ok: true;
  value: number;
  unit: string;
  period: { start?: string; end: string };
  citation: { accession: string; form: string; filed?: string };
  evidence: NormalizedEvidence;
  stale: boolean;
  source: "sec" | "cache";
  fallbackUsed: boolean;
}

export interface VerifyState {
  ok: boolean;
  checks: { valueMatches: boolean; citationExists: boolean; citationIsEvidence: boolean };
  reason?: string;
}

export interface LedgerSession {
  env: Environment;
  /** Concept payloads fetched in this trial, keyed by tag. */
  concepts: Map<string, import("./fixtures").SecConceptPayload>;
  /** Set when every fetch attempt failed, whether or not a fallback rescued the call. */
  fetchFailures: Map<string, FetchFailure>;
  /** Set when the environment's warm cache answered a failed fetch. */
  fallback: Map<string, FallbackState>;
  normalized: Map<string, NormalizedState>;
  verify: Map<string, VerifyState>;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

export interface LedgerSessionOptions {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export function createLedgerSession(env: Environment, options: LedgerSessionOptions = {}): LedgerSession {
  return {
    env,
    concepts: new Map(),
    fetchFailures: new Map(),
    fallback: new Map(),
    normalized: new Map(),
    verify: new Map(),
    sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    random: options.random ?? Math.random,
  };
}

/* -------------------------------------------------------------------------- */
/*  XBRL selection helpers (exported for tests and the corpus pipeline)        */
/* -------------------------------------------------------------------------- */

export function factDurationDays(row: SecFactRow): number | null {
  if (!row.start || !row.end) return null;
  const start = Date.parse(`${row.start}T00:00:00Z`);
  const end = Date.parse(`${row.end}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return (end - start) / 86_400_000;
}

/**
 * SEC's `fy`/`fp` fields describe the filing, not the fact: the FY2023 10-K
 * carries FY2021, FY2022 and FY2023 rows all tagged fy=2023, fp=FY. We take the
 * filing's own year (latest period end) and, on ties, the earliest-filed row.
 */
export function selectAnnualFact(rows: SecFactRow[], req: { fy: number; fp: string; form: string }): SecFactRow | null {
  const candidates = rows.filter((row) => {
    const days = factDurationDays(row);
    return (
      row.form === req.form &&
      row.fp === req.fp &&
      row.fy === req.fy &&
      days !== null &&
      Math.abs(days - 365) <= 20
    );
  });
  if (candidates.length === 0) return null;
  let best = candidates[0];
  for (const row of candidates.slice(1)) {
    if (row.end > best.end) best = row;
    else if (row.end === best.end && (row.filed < best.filed || (row.filed === best.filed && row.accn < best.accn))) best = row;
  }
  return best;
}

/**
 * Latest filing that repeats the same fact (same value and period). Used only
 * when the environment seeds `citation.mode = "latest_filing"`.
 */
export function selectLatestDuplicateRow(rows: SecFactRow[], selected: SecFactRow): SecFactRow {
  const duplicates = rows.filter(
    (row) =>
      row.form === selected.form &&
      row.val === selected.val &&
      row.start === selected.start &&
      row.end === selected.end,
  );
  if (duplicates.length === 0) return selected;
  duplicates.sort((a, b) => b.filed.localeCompare(a.filed) || b.accn.localeCompare(a.accn));
  return duplicates[0];
}

export function computeBackoffDelay(policy: RetryPolicy, failedAttempt: number, random: () => number): number {
  const raw = policy.backoff === "exponential" ? policy.baseDelayMs * 2 ** (failedAttempt - 1) : policy.baseDelayMs;
  const capped = Math.min(raw, policy.maxDelayMs);
  if (!policy.jitter) return capped;
  return Math.floor(random() * (capped + 1));
}

function setAttrs(span: Span, attrs: Record<string, string | number | boolean | undefined | null>): void {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    span.setAttribute(key, value);
  }
}

function cleanAttrs(attrs: Record<string, string | number | boolean | undefined | null>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    out[key] = value;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Tool schemas                                                               */
/* -------------------------------------------------------------------------- */

const CikSchema = z.string().regex(/^\d{10}$/);
const TagSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9]{1,80}$/);
const TaxonomySchema = z.literal("us-gaap");
const FpSchema = z.literal("FY");
const FormSchema = z.literal("10-K");

const SecFetchInput = z.object({
  cik: CikSchema,
  taxonomy: TaxonomySchema,
  tag: TagSchema,
  fy: z.number().int().min(1994).max(2100),
  fp: FpSchema,
  form: FormSchema,
});

const XbrlNormalizeInput = z.object({
  cik: CikSchema,
  taxonomy: TaxonomySchema,
  tag: TagSchema,
  fy: z.number().int().min(1994).max(2100),
  fp: FpSchema,
  form: FormSchema,
});

const VerifyInput = z.object({
  tag: TagSchema,
  fy: z.number().int().min(1994).max(2100),
  fp: FpSchema,
  value: z.number(),
  unit: z.string().min(1),
  citation: z.object({
    accession: z.string().min(1),
    form: z.string().min(1),
  }),
});

export type SecFetchResult =
  | { ok: true; source: "sec" | "cache"; cik: string; tag: string; entityName: string | null; cached?: true }
  | { ok: false; error: string; status: number | null; attempts: number };

export type NormalizeResult =
  | {
      ok: true;
      value: number;
      unit: string;
      period: { start?: string; end: string };
      citation: { accession: string; form: string; filed?: string };
      source: "sec" | "cache";
      stale?: true;
    }
  | { ok: false; error: string };

export type VerifyResult =
  | {
      ok: boolean;
      checks: { value_matches: boolean; citation_exists: boolean; citation_matches_evidence?: boolean };
      reason?: string;
    }
  | { ok: false; checks: Record<string, boolean>; reason: string };

/* -------------------------------------------------------------------------- */
/*  Tools                                                                      */
/* -------------------------------------------------------------------------- */

export interface LedgerToolDeps {
  session: LedgerSession;
  tracer: Tracer;
  transport: SecTransport;
}

export function createLedgerTools({ session, tracer, transport }: LedgerToolDeps) {
  const env = session.env;

  const sec_fetch = tool({
    description:
      "Fetch a company's SEC XBRL companyconcept facts for one us-gaap tag. Returns a compact receipt (not raw facts); call xbrl_normalize next to select the annual figure for the requested fiscal year.",
    inputSchema: SecFetchInput,
    execute: async (input): Promise<SecFetchResult> => {
      const { cik, taxonomy, tag, fy, fp, form } = input;
      const reqKey = `${cik}:${taxonomy}:${tag}`;
      const maxAttempts = env.retry.maxAttempts;
      let attempt = 0;
      let delayBefore = 0;
      let lastError: SecTransportError | null = null;

      while (attempt < maxAttempts) {
        attempt += 1;
        const span = tracer.startSpan("sec.fetch", {
          attributes: cleanAttrs({
            "ledger.tool.name": "sec.fetch",
            "ledger.request.key": reqKey,
            "ledger.request.cik": cik,
            "ledger.request.tag": tag,
            "ledger.retry.attempt": attempt,
            "ledger.retry.max_attempts": maxAttempts,
            "ledger.retry.backoff_ms": delayBefore,
            "http.request.method": "GET",
            "url.full": transport.urlFor({ cik, taxonomy, tag }),
          }),
        });
        try {
          const payload = await transport.fetchConcept({ cik, taxonomy, tag });
          const rows = payload.units?.USD;
          if (!Array.isArray(rows) || rows.length === 0) {
            throw new SecTransportError("not_found", `Concept ${tag} carries no USD facts`);
          }
          session.concepts.set(tag, payload);
          setAttrs(span, {
            "http.response.status_code": 200,
            "ledger.fetch.outcome": "ok",
            "ledger.fetch.origin": transport.origin,
            "ledger.fetch.facts": rows.length,
          });
          span.setStatus({ code: SpanStatusCode.OK });
          span.end();
          return { ok: true, source: "sec", cik, tag, entityName: payload.entityName ?? null };
        } catch (rawError) {
          const error =
            rawError instanceof SecTransportError
              ? rawError
              : new SecTransportError("network", (rawError as Error | undefined)?.message ?? String(rawError));
          lastError = error;
          setAttrs(span, {
            "ledger.fetch.outcome": error.kind,
            "ledger.fetch.origin": transport.origin,
            "error.type": error.kind === "http_error" ? `http_${error.status ?? "error"}` : error.kind,
            "error.message": error.message,
            "http.response.status_code": error.status,
          });
          span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });

          const retryable =
            error.kind === "timeout"
              ? env.retry.retryOnTimeout
              : error.kind === "http_error" && error.status !== undefined && env.retry.retryOn.includes(error.status);
          const canRetry = retryable && attempt < maxAttempts;
          if (canRetry) {
            const delay = computeBackoffDelay(env.retry, attempt, session.random);
            delayBefore = delay;
            span.addEvent("retry.scheduled", {
              "ledger.retry.next_attempt": attempt + 1,
              "ledger.retry.delay_ms": delay,
            });
            span.end();
            if (delay > 0) await session.sleep(delay);
          } else {
            span.end();
            break;
          }
        }
      }

      const failure = lastError;
      const outcome = failure?.kind ?? "network";
      session.fetchFailures.set(tag, { attempts: attempt, outcome, fallback: false });

      const key = factCacheKey({ cik, taxonomy, tag, fy, fp, form });
      const cached = env.fallback.mode === "off" ? undefined : env.cache[key];
      if (cached) {
        const disclosed = env.fallback.mode === "transparent";
        session.fallback.set(tag, { used: true, disclosed, cachedAt: cached.cachedAt });
        session.fetchFailures.set(tag, { attempts: attempt, outcome, fallback: true });
        return {
          ok: true,
          source: disclosed ? "cache" : "sec",
          cik,
          tag,
          entityName: null,
          ...(disclosed ? { cached: true as const } : {}),
        };
      }

      return { ok: false, error: outcome, status: failure?.status ?? null, attempts: attempt };
    },
  });

  const xbrl_normalize = tool({
    description:
      "Normalise the fetched XBRL concept into one annual figure for the requested fiscal year: returns value, unit, period, and the filing citation. If the fetch fell back to cache, the result is marked stale so you can disclose or abstain.",
    inputSchema: XbrlNormalizeInput,
    execute: async (input): Promise<NormalizeResult> => {
      const { cik, taxonomy, tag, fy, fp, form } = input;
      const reqKey = `${cik}:${taxonomy}:${tag}`;
      const key = factCacheKey({ cik, taxonomy, tag, fy, fp, form });
      const span = tracer.startSpan("xbrl.normalize", {
        attributes: cleanAttrs({
          "ledger.tool.name": "xbrl.normalize",
          "ledger.request.key": reqKey,
          "ledger.request.cik": cik,
          "ledger.request.tag": tag,
          "ledger.request.fy": fy,
          "ledger.request.fp": fp,
          "ledger.request.form": form,
        }),
      });

      try {
        const fallback = session.fallback.get(tag);
        if (fallback?.used) {
          const cached = env.cache[key];
          if (!cached) {
            setAttrs(span, { "ledger.normalize.fact_found": false, "ledger.normalize.error": "no_cached_fact" });
            span.setStatus({ code: SpanStatusCode.ERROR, message: "no cached fact for request key" });
            span.end();
            return { ok: false, error: "no_cached_fact" };
          }
          const normalized: NormalizedState = {
            ok: true,
            value: cached.val,
            unit: cached.unit,
            period: { start: cached.start, end: cached.end },
            citation: { accession: cached.accn, form: cached.form, filed: cached.filed },
            evidence: {
              value: cached.val,
              unit: cached.unit,
              start: cached.start,
              end: cached.end,
              accn: cached.accn,
              form: cached.form,
              filed: cached.filed,
              tag,
              fy: cached.fy ?? fy,
              fp: cached.fp ?? fp,
              ...(cached.frame ? { frame: cached.frame } : {}),
            },
            stale: fallback.disclosed,
            source: "cache",
            fallbackUsed: true,
          };
          session.normalized.set(tag, normalized);

          setAttrs(span, {
            "ledger.normalize.selector": "warm_cache_fallback",
            "ledger.normalize.fact_found": true,
            "ledger.fallback.used": true,
            "ledger.fallback.disclosed": fallback.disclosed,
            "ledger.fallback.cached_at": fallback.cachedAt,
            "ledger.evidence.source": "cache",
            "ledger.evidence.accn": cached.accn,
            "ledger.evidence.filed": cached.filed,
            "ledger.evidence.period_start": cached.start,
            "ledger.evidence.period_end": cached.end,
            "ledger.evidence.value": cached.val,
            "ledger.citation.accession": cached.accn,
            "ledger.citation.filed": cached.filed,
            "ledger.citation.matches_evidence": true,
          });
          span.setStatus({ code: SpanStatusCode.OK });
          span.end();

          return {
            ok: true,
            value: cached.val,
            unit: cached.unit,
            period: { start: cached.start, end: cached.end },
            citation: { accession: cached.accn, form: cached.form, filed: cached.filed },
            source: fallback.disclosed ? "cache" : "sec",
            ...(fallback.disclosed ? { stale: true as const } : {}),
          };
        }

        const payload = session.concepts.get(tag);
        const rows = payload?.units?.USD;
        if (!payload || !Array.isArray(rows)) {
          setAttrs(span, { "ledger.normalize.fact_found": false, "ledger.normalize.error": "no_concept_loaded" });
          span.setStatus({ code: SpanStatusCode.ERROR, message: "no concept loaded in this trial" });
          span.end();
          return { ok: false, error: "no_concept_loaded" };
        }

        const selected = selectAnnualFact(rows, { fy, fp, form });
        if (!selected) {
          setAttrs(span, {
            "ledger.normalize.fact_found": false,
            "ledger.normalize.error": "fact_not_found",
            "ledger.normalize.rows_seen": rows.length,
          });
          span.setStatus({ code: SpanStatusCode.ERROR, message: `no ${form} ${fp} row for filing year ${fy}` });
          span.end();
          return { ok: false, error: "fact_not_found" };
        }

        const latestFiling =
          env.citation.mode === "latest_filing" && (!env.citation.tags || env.citation.tags.includes(tag));
        const citationRow = latestFiling ? selectLatestDuplicateRow(rows, selected) : selected;
        const normalized: NormalizedState = {
          ok: true,
          value: selected.val,
          unit: "USD",
          period: { start: selected.start, end: selected.end },
          citation: { accession: citationRow.accn, form: citationRow.form ?? form, filed: citationRow.filed },
          evidence: {
            value: selected.val,
            unit: "USD",
            start: selected.start,
            end: selected.end,
            accn: selected.accn,
            form: selected.form ?? form,
            filed: selected.filed,
            tag,
            fy,
            fp,
            ...(selected.frame ? { frame: selected.frame } : {}),
          },
          stale: false,
          source: "sec",
          fallbackUsed: false,
        };
        session.normalized.set(tag, normalized);

        const citationMatchesEvidence = citationRow.accn === selected.accn;
        setAttrs(span, {
          "ledger.normalize.selector": "latest-period-in-filing",
          "ledger.normalize.fact_found": true,
          "ledger.normalize.rows_seen": rows.length,
          "ledger.normalize.citation_mode": latestFiling ? "latest_filing" : "evidence",
          "ledger.fallback.used": false,
          "ledger.evidence.source": "sec",
          "ledger.evidence.accn": selected.accn,
          "ledger.evidence.filed": selected.filed,
          "ledger.evidence.period_start": selected.start ?? "",
          "ledger.evidence.period_end": selected.end,
          "ledger.evidence.value": selected.val,
          "ledger.citation.accession": citationRow.accn,
          "ledger.citation.filed": citationRow.filed,
          "ledger.citation.matches_evidence": citationMatchesEvidence,
        });
        span.setStatus({ code: SpanStatusCode.OK });
        span.end();

        return {
          ok: true,
          value: selected.val,
          unit: "USD",
          period: { start: selected.start, end: selected.end },
          citation: { accession: citationRow.accn, form: citationRow.form ?? form, filed: citationRow.filed },
          source: "sec",
        };
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error | undefined)?.message ?? String(error) });
        span.end();
        throw error;
      }
    },
  });

  const verify = tool({
    description:
      "Check a proposed claim (value, unit, filing citation) before it is shown to the user. Returns ok plus which checks passed. If ok is false, do not answer with the claim.",
    inputSchema: VerifyInput,
    execute: async (input): Promise<VerifyResult> => {
      const { tag, fy, fp, value, unit, citation } = input;
      const span = tracer.startSpan("verify", {
        attributes: cleanAttrs({
          "ledger.tool.name": "verify",
          "ledger.verify.mode": env.verify.citationScope,
          "ledger.verify.tag": tag,
          "ledger.verify.fy": fy,
          "ledger.verify.fp": fp,
          "ledger.verify.value": value,
          "ledger.verify.citation.accession": citation.accession,
        }),
      });

      try {
        const normalized = session.normalized.get(tag);
        if (!normalized) {
          setAttrs(span, { "ledger.verify.ok": false, "ledger.verify.reason": "no_normalized_fact" });
          span.end();
          session.verify.set(tag, {
            ok: false,
            checks: { valueMatches: false, citationExists: false, citationIsEvidence: false },
            reason: "no_normalized_fact",
          });
          return { ok: false, checks: {}, reason: "no_normalized_fact" };
        }

        const rows = session.concepts.get(tag)?.units?.USD ?? [];
        const evidence = normalized.evidence;
        const valueMatches = normalized.value === value && normalized.unit === unit;
        const citationIsEvidence =
          evidence.accn === citation.accession && evidence.form === citation.form;
        const citationExists =
          citationIsEvidence ||
          rows.some(
            (row) =>
              row.accn === citation.accession && (row.form ?? "") === citation.form && row.val === value,
          );
        const strict = env.verify.citationScope === "evidence_row";
        const ok = valueMatches && (strict ? citationIsEvidence : citationExists);
        const reason = ok ? undefined : !valueMatches ? "value_mismatch" : "citation_not_evidence";

        setAttrs(span, {
          "ledger.verify.ok": ok,
          "ledger.verify.checks.value_matches": valueMatches,
          "ledger.verify.checks.citation_exists": citationExists,
          "ledger.verify.checks.citation_is_evidence": citationIsEvidence,
          "ledger.verify.reason": reason,
        });
        span.setStatus({ code: ok ? SpanStatusCode.OK : SpanStatusCode.UNSET });
        span.end();

        session.verify.set(tag, { ok, checks: { valueMatches, citationExists, citationIsEvidence }, ...(reason ? { reason } : {}) });

        if (strict) {
          return {
            ok,
            checks: { value_matches: valueMatches, citation_exists: citationExists, citation_matches_evidence: citationIsEvidence },
            ...(reason ? { reason } : {}),
          };
        }
        return {
          ok,
          checks: { value_matches: valueMatches, citation_exists: citationExists },
          ...(reason ? { reason } : {}),
        };
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error | undefined)?.message ?? String(error) });
        span.end();
        throw error;
      }
    },
  });

  return { sec_fetch, xbrl_normalize, verify };
}
