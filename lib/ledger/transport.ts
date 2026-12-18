import { assertSafeConceptRequest, loadFixtureConcept, type SecConceptPayload } from "./fixtures";
import type { Environment } from "./schemas";

export interface ConceptRequest {
  cik: string;
  taxonomy: string;
  tag: string;
}

export type TransportErrorKind = "http_error" | "timeout" | "not_found" | "network";

export class SecTransportError extends Error {
  constructor(
    public readonly kind: TransportErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "SecTransportError";
  }
}

export interface SecTransport {
  readonly origin: "replay_fixture" | "live_http";
  urlFor(req: ConceptRequest): string;
  fetchConcept(req: ConceptRequest): Promise<SecConceptPayload>;
}

/** Replays trimmed, real companyconcept payloads bundled under data/fixtures/sec. */
export class FixtureSecTransport implements SecTransport {
  readonly origin = "replay_fixture" as const;

  urlFor(req: ConceptRequest): string {
    return `fixture://sec/CIK${req.cik}/${req.tag}.json`;
  }

  async fetchConcept(req: ConceptRequest): Promise<SecConceptPayload> {
    assertSafeConceptRequest(req);
    const payload = await loadFixtureConcept(req);
    if (!payload) {
      throw new SecTransportError("not_found", `No bundled concept for ${req.tag} (${req.cik})`);
    }
    return payload;
  }
}

/**
 * Wraps a transport with the environment's network rules. Faults are counted per
 * tag per trial: the first `failFirst` attempts fail, later attempts reach the
 * underlying source. Nothing here knows the expected answer.
 */
export class FaultInjectingSecTransport implements SecTransport {
  private readonly attemptsByTag = new Map<string, number>();
  readonly origin: "replay_fixture" | "live_http";

  constructor(
    private readonly inner: SecTransport,
    private readonly env: Environment,
  ) {
    this.origin = inner.origin;
  }

  urlFor(req: ConceptRequest): string {
    return this.inner.urlFor(req);
  }

  async fetchConcept(req: ConceptRequest): Promise<SecConceptPayload> {
    assertSafeConceptRequest(req);
    const count = (this.attemptsByTag.get(req.tag) ?? 0) + 1;
    this.attemptsByTag.set(req.tag, count);

    const rule = this.env.network.rules.find((r) => r.tag === req.tag);
    if (rule && count <= rule.failFirst) {
      if (rule.fault === "timeout") {
        throw new SecTransportError("timeout", `Simulated timeout for ${req.tag} (attempt ${count})`);
      }
      const status = rule.status ?? 503;
      throw new SecTransportError("http_error", `Simulated HTTP ${status} for ${req.tag} (attempt ${count})`, status);
    }

    return this.inner.fetchConcept(req);
  }
}

const SEC_CONCEPT_BASE = "https://data.sec.gov/api/xbrl/companyconcept";

export interface LiveSecTransportOptions {
  userAgent?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Fetches the live SEC XBRL companyconcept endpoint. Needs egress that SEC accepts. */
export class LiveSecTransport implements SecTransport {
  readonly origin = "live_http" as const;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LiveSecTransportOptions = {}) {
    this.userAgent =
      options.userAgent ??
      process.env.SEC_USER_AGENT ??
      "evals-workshop/0.1 (https://github.com/asub927/evals-workshop)";
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  urlFor(req: ConceptRequest): string {
    assertSafeConceptRequest(req);
    return `${SEC_CONCEPT_BASE}/CIK${req.cik}/${req.taxonomy}/${req.tag}.json`;
  }

  async fetchConcept(req: ConceptRequest): Promise<SecConceptPayload> {
    const url = this.urlFor(req);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: {
          "User-Agent": this.userAgent,
          "Accept-Encoding": "gzip, deflate",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const name = (error as Error | undefined)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new SecTransportError("timeout", `SEC request timed out after ${this.timeoutMs}ms: ${url}`);
      }
      throw new SecTransportError("network", `SEC request failed: ${(error as Error)?.message ?? String(error)}`);
    }

    if (response.status === 404) {
      throw new SecTransportError("not_found", `SEC has no concept at ${url}`, 404);
    }
    if (!response.ok) {
      throw new SecTransportError("http_error", `SEC responded ${response.status} for ${url}`, response.status);
    }

    let payload: SecConceptPayload;
    try {
      payload = (await response.json()) as SecConceptPayload;
    } catch {
      throw new SecTransportError("network", `SEC returned non-JSON for ${url}`);
    }
    if (!payload || typeof payload !== "object" || typeof payload.units !== "object") {
      throw new SecTransportError("network", `SEC payload has no units object for ${url}`);
    }
    return payload;
  }
}

export function createReplayTransport(env: Environment, inner: SecTransport = new FixtureSecTransport()): SecTransport {
  return new FaultInjectingSecTransport(inner, env);
}
