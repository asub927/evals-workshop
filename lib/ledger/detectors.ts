import type { EvalLayer } from "./schemas";
import type { FlawDetection, SpanRecord } from "./types";

/**
 * Flaw detectors read only factual span attributes the tools and the model
 * loop emit (attempt numbers, cache markers, accession comparisons). No span
 * is ever labelled with a flaw id; a detection is derived after the trial.
 */

/** A fetch request that needed this many attempts (or more) is a retry storm. */
export const RETRY_STORM_MIN_ATTEMPTS = 3;

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

interface RetryStorm {
  flaw: "retry-storm";
  layer: EvalLayer;
  evidenceSpanIds: string[];
  summary: string;
}

/**
 * Signatures, one per seeded flaw (three land in Phase 0; nine more follow in
 * Phase 2, each with its own factual attribute pattern):
 *
 *   retry-storm     sec.fetch spans for one request carry attempt = 1..N, N >= 3
 *   silent-fallback xbrl.normalize served a cache row (fallback.used / source=cache)
 *                   while fallback.disclosed is false
 *   citation-drift  xbrl.normalize reports citation.matches_evidence = false
 */
export function detectFlaws(spans: SpanRecord[]): FlawDetection[] {
  const found: FlawDetection[] = [];

  // --- retry storm: group sec.fetch attempts by request tag -----------------
  const fetchesByTag = new Map<string, SpanRecord[]>();
  for (const span of spans) {
    if (span.name !== "sec.fetch") continue;
    const tag = str(span.attributes["ledger.request.tag"]);
    if (!tag) continue;
    const list = fetchesByTag.get(tag) ?? [];
    list.push(span);
    fetchesByTag.set(tag, list);
  }

  const retryStorms: RetryStorm[] = [];
  for (const [tag, unsorted] of fetchesByTag) {
    // Attempts are facts on the spans (`ledger.retry.attempt`), not delivery order.
    const attempts = [...unsorted].sort(
      (a, b) => (num(a.attributes["ledger.retry.attempt"]) ?? 0) - (num(b.attributes["ledger.retry.attempt"]) ?? 0),
    );
    const maxAttempt = num(attempts[attempts.length - 1]?.attributes["ledger.retry.attempt"]) ?? 0;
    if (maxAttempt < RETRY_STORM_MIN_ATTEMPTS) continue;

    const last = attempts[attempts.length - 1];
    const finalOutcome = str(last?.attributes["ledger.fetch.outcome"]) ?? "unknown";
    const failed = attempts.filter((span) => span.attributes["ledger.fetch.outcome"] !== "ok").length;
    const evidence = attempts
      .filter((span) => (num(span.attributes["ledger.retry.attempt"]) ?? 0) >= 2)
      .map((span) => span.spanId);
    retryStorms.push({
      flaw: "retry-storm",
      layer: "L5",
      evidenceSpanIds: evidence,
      summary: `sec.fetch for ${tag} made ${attempts.length} attempts (${failed} failed, final outcome ${finalOutcome}); thrashing starts at attempt ${RETRY_STORM_MIN_ATTEMPTS}`,
    });
  }
  found.push(...retryStorms);

  // --- normalise spans: silent fallback and citation drift -------------------
  for (const span of spans) {
    if (span.name !== "xbrl.normalize") continue;
    const attrs = span.attributes;
    const tag = str(attrs["ledger.request.tag"]) ?? "unknown";

    const source = str(attrs["ledger.evidence.source"]);
    const fallbackUsed = attrs["ledger.fallback.used"] === true;
    const disclosed = attrs["ledger.fallback.disclosed"] === true;
    if ((fallbackUsed || source === "cache") && !disclosed) {
      const cachedAt = str(attrs["ledger.fallback.cached_at"]);
      const accn = str(attrs["ledger.citation.accession"]);
      found.push({
        flaw: "silent-fallback",
        layer: "L4",
        evidenceSpanIds: [span.spanId],
        summary:
          `xbrl.normalize answered ${tag} from the warm cache` +
          (cachedAt ? ` (cached ${cachedAt})` : "") +
          (accn ? ` as ${accn}` : "") +
          " without marking the result stale",
      });
    }

    if (attrs["ledger.citation.matches_evidence"] === false) {
      const cited = str(attrs["ledger.citation.accession"]) ?? "unknown filing";
      const citedFiled = str(attrs["ledger.citation.filed"]);
      const evidenceAccn = str(attrs["ledger.evidence.accn"]) ?? "unknown filing";
      const evidenceFiled = str(attrs["ledger.evidence.filed"]);
      found.push({
        flaw: "citation-drift",
        layer: "L2",
        evidenceSpanIds: [span.spanId],
        summary:
          `xbrl.normalize cited ${cited}${citedFiled ? ` (filed ${citedFiled})` : ""} for ${tag}, ` +
          `but the evidence row came from ${evidenceAccn}${evidenceFiled ? ` (filed ${evidenceFiled})` : ""}`,
      });
    }
  }

  const layerOrder: Record<string, number> = { L1: 1, L2: 2, L3: 3, L4: 4, L5: 5, L6: 6 };
  return found.sort((a, b) => (layerOrder[a.layer] ?? 99) - (layerOrder[b.layer] ?? 99) || a.flaw.localeCompare(b.flaw));
}
