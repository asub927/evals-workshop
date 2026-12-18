import type { SpanRecord } from "../../lib/ledger/types";

const TOOL_SPANS = new Set(["sec.fetch", "xbrl.normalize", "verify"]);

function attr(span: SpanRecord, key: string): unknown {
  return span.attributes[key];
}

function yesNo(value: unknown): string {
  return value === true ? "yes" : value === false ? "no" : "—";
}

interface SpanDescription {
  head: string;
  chips: { text: string; tone?: "bad" | "good" | "accent" }[];
}

function describeSpan(span: SpanRecord): SpanDescription {
  const a = span.attributes;
  if (span.name === "sec.fetch") {
    const attempt = attr(span, "ledger.retry.attempt");
    const max = attr(span, "ledger.retry.max_attempts");
    const status = attr(span, "http.response.status_code");
    const outcome = attr(span, "ledger.fetch.outcome");
    const backoff = attr(span, "ledger.retry.backoff_ms");
    const failed = outcome !== "ok";
    const chips: SpanDescription["chips"] = [];
    if (status !== undefined) chips.push({ text: `HTTP ${String(status)}`, tone: failed ? "bad" : "good" });
    if (outcome !== undefined) chips.push({ text: `outcome ${String(outcome)}`, tone: failed ? "bad" : "good" });
    if (typeof attempt === "number" && attempt > 1 && typeof backoff === "number") {
      chips.push({ text: `backoff ${backoff}ms` });
    }
    return { head: `attempt ${String(attempt ?? "?")} / ${String(max ?? "?")}`, chips };
  }

  if (span.name === "xbrl.normalize") {
    const selector = attr(span, "ledger.normalize.selector");
    const found = attr(span, "ledger.normalize.fact_found");
    const fallback = attr(span, "ledger.fallback.used");
    const disclosed = attr(span, "ledger.fallback.disclosed");
    const cachedAt = attr(span, "ledger.fallback.cached_at");
    const source = attr(span, "ledger.evidence.source");
    const evidenceAccn = attr(span, "ledger.evidence.accn");
    const evidenceFiled = attr(span, "ledger.evidence.filed");
    const citationAccn = attr(span, "ledger.citation.accession");
    const matches = attr(span, "ledger.citation.matches_evidence");
    const citationMode = attr(span, "ledger.normalize.citation_mode");
    const chips: SpanDescription["chips"] = [];
    chips.push({ text: `fact_found ${yesNo(found)}`, tone: found === false ? "bad" : "good" });
    if (fallback === true) {
      chips.push({ text: `fallback used · disclosed ${yesNo(disclosed)}`, tone: "bad" });
      if (typeof cachedAt === "string") chips.push({ text: `cached ${cachedAt.slice(0, 10)}`, tone: "bad" });
    }
    if (source !== undefined) chips.push({ text: `source ${String(source)}`, tone: source === "cache" ? "bad" : undefined });
    if (citationMode !== undefined) chips.push({ text: `citation mode ${String(citationMode)}`, tone: citationMode === "latest_filing" ? "accent" : undefined });
    if (evidenceAccn !== undefined) {
      chips.push({ text: `evidence ${String(evidenceAccn)}${typeof evidenceFiled === "string" ? ` (${evidenceFiled})` : ""}` });
    }
    if (citationAccn !== undefined) {
      chips.push({
        text: `cited ${String(citationAccn)}`,
        tone: matches === false ? "bad" : matches === true ? undefined : "accent",
      });
    }
    if (matches !== undefined) chips.push({ text: `citation matches evidence ${yesNo(matches)}`, tone: matches === false ? "bad" : "good" });
    return { head: String(selector ?? "normalize"), chips };
  }

  if (span.name === "verify") {
    const mode = attr(span, "ledger.verify.mode");
    const ok = attr(span, "ledger.verify.ok");
    const valueMatches = attr(span, "ledger.verify.checks.value_matches");
    const citationExists = attr(span, "ledger.verify.checks.citation_exists");
    const citationIsEvidence = attr(span, "ledger.verify.checks.citation_is_evidence");
    const chips: SpanDescription["chips"] = [
      { text: `ok ${yesNo(ok)}`, tone: ok === false ? "bad" : "good" },
      { text: `value_matches ${yesNo(valueMatches)}`, tone: valueMatches === false ? "bad" : undefined },
      { text: `citation_exists ${yesNo(citationExists)}`, tone: citationExists === false ? "bad" : undefined },
      { text: `citation_is_evidence ${yesNo(citationIsEvidence)}`, tone: citationIsEvidence === false ? "bad" : "good" },
    ];
    return { head: `mode ${String(mode ?? "?")}`, chips };
  }

  return { head: span.name, chips: [] };
}

/**
 * The factual span evidence for a recorded trial. Only the three tool spans
 * are shown inline; every other span is available in the raw JSON details.
 */
export function SpanEvidence({ spans }: { spans: SpanRecord[] }) {
  const toolSpans = spans.filter((span) => TOOL_SPANS.has(span.name));

  return (
    <div className="trace-box">
      <h4>Tool spans · factual attributes only</h4>
      {toolSpans.length === 0 ? (
        <p className="hint">No tool spans in this trial.</p>
      ) : (
        <div className="table-scroll">
          <table className="span-table">
            <thead>
              <tr>
                <th>Tool span</th>
                <th>Headline</th>
                <th>Attributes</th>
              </tr>
            </thead>
            <tbody>
              {toolSpans.map((span) => {
                const description = describeSpan(span);
                return (
                  <tr key={span.spanId} className={span.status.code === "ERROR" ? "err" : undefined}>
                    <td className="span-name">{span.name}</td>
                    <td>{description.head}</td>
                    <td>
                      <span className="attr-chips">
                        {description.chips.map((chip) => (
                          <span key={chip.text} className={`attr-chip${chip.tone ? ` ${chip.tone}` : ""}`}>
                            {chip.text}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <details>
        <summary>Raw spans ({spans.length})</summary>
        <pre className="code">{JSON.stringify(spans, null, 2)}</pre>
      </details>
    </div>
  );
}
