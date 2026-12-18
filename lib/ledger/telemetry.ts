import { context, type Tracer } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BasicTracerProvider,
  SimpleSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import type { SpanEventRecord, SpanRecord } from "./types";

const STATUS_NAMES = ["UNSET", "OK", "ERROR"] as const;

/**
 * Installs an AsyncLocalStorage context manager once per process so tool spans
 * nest inside the active AI SDK span. Safe to call from scripts, tests and routes.
 */
export function ensureTraceContext(): void {
  const g = globalThis as typeof globalThis & { __ledgerTraceContext?: boolean };
  if (g.__ledgerTraceContext) return;
  try {
    const manager = new AsyncLocalStorageContextManager();
    manager.enable();
    const installed = context.setGlobalContextManager(manager);
    if (!installed) manager.disable();
  } catch {
    // Another context manager is already registered; active-span parenting still works.
  }
  g.__ledgerTraceContext = true;
}

export class InMemorySpanCollector {
  readonly spans: ReadableSpan[] = [];

  export(spans: ReadableSpan[], resultCallback: (result: { code: number; error?: Error }) => void): void {
    this.spans.push(...spans);
    resultCallback({ code: 0 });
  }

  async shutdown(): Promise<void> {}
  async forceFlush(): Promise<void> {}
}

function hrTimeToMs(hr: readonly [number, number]): number {
  return hr[0] * 1000 + hr[1] / 1e6;
}

function hrTimeToIso(hr: readonly [number, number]): string {
  return new Date(hrTimeToMs(hr)).toISOString();
}

function normaliseValue(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) return value.map(normaliseValue);
  if (value && typeof value === "object") {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return String(value);
    }
  }
  return value;
}

function normaliseAttributes(attributes: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!attributes || typeof attributes !== "object") return out;
  for (const [key, value] of Object.entries(attributes as Record<string, unknown>)) {
    if (value === undefined) continue;
    out[key] = normaliseValue(value);
  }
  return out;
}

export function serializeSpan(span: ReadableSpan): SpanRecord {
  const sc = span.spanContext();
  const startMs = hrTimeToMs(span.startTime);
  const endMs = hrTimeToMs(span.endTime);
  const events: SpanEventRecord[] = (span.events ?? []).map((event) => ({
    name: event.name,
    time: hrTimeToIso(event.time),
    attributes: normaliseAttributes(event.attributes),
  }));
  const code = (STATUS_NAMES[span.status.code] ?? "UNSET") as "UNSET" | "OK" | "ERROR";
  return {
    traceId: sc.traceId,
    spanId: sc.spanId,
    parentSpanId: span.parentSpanContext?.spanId ?? null,
    name: span.name,
    kind: span.kind,
    startTime: hrTimeToIso(span.startTime),
    endTime: hrTimeToIso(span.endTime),
    durationMs: Math.max(0, endMs - startMs),
    status: { code, ...(span.status.message ? { message: span.status.message } : {}) },
    attributes: normaliseAttributes(span.attributes),
    events,
    resource: normaliseAttributes(span.resource?.attributes),
  };
}

export interface TraceSession {
  tracer: Tracer;
  rawSpans(): ReadableSpan[];
  /** Serialized spans sorted by start time. */
  collect(): SpanRecord[];
  shutdown(): Promise<void>;
}

/** Creates an isolated tracer + span collector for one trial. */
export function createTraceSession(serviceName = "ledger"): TraceSession {
  ensureTraceContext();
  const collector = new InMemorySpanCollector();
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ "service.name": serviceName }),
    spanProcessors: [new SimpleSpanProcessor(collector as unknown as SpanExporter)],
  });
  const tracer = provider.getTracer(serviceName);
  return {
    tracer,
    rawSpans: () => [...collector.spans],
    collect: () =>
      collector.spans
        .map(serializeSpan)
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.spanId.localeCompare(b.spanId)),
    shutdown: async () => {
      await provider.shutdown();
    },
  };
}

/**
 * Best-effort OTLP/HTTP export when OTEL_EXPORTER_OTLP_ENDPOINT is set.
 * Never throws: telemetry shipping must not break a trial.
 */
export async function maybeExportOtlp(spans: ReadableSpan[]): Promise<boolean> {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint || spans.length === 0) return false;
  try {
    const { OTLPTraceExporter } = await import("@opentelemetry/exporter-trace-otlp-http");
    const url = `${endpoint.replace(/\/+$/, "")}/v1/traces`;
    const exporter = new OTLPTraceExporter({ url });
    const ok = await new Promise<boolean>((resolve) => {
      exporter.export(spans, (result) => resolve(result.code === 0));
    });
    await exporter.shutdown().catch(() => undefined);
    return ok;
  } catch {
    return false;
  }
}
