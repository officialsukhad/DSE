import "server-only";
import { SpanStatusCode, trace, type Attributes } from "@opentelemetry/api";
import {
  BatchSpanProcessor,
  type ReadableSpan,
  type Span,
  type SpanExporter,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { OTLPHttpProtoTraceExporter, registerOTel } from "@vercel/otel";
import { cloudflareRequest } from "./cloudflare";
import type { Env } from "./env";
import { describeError } from "./log";

/** Every request gets a trace ID. Traces leave the server only when an address to send them to is set. */
export function startTracing({ APP_ENV, RELEASE_SHA, OTEL_EXPORTER_OTLP_ENDPOINT }: Env): void {
  registerOTel({
    serviceName: "dse-web",
    attributes: { "deployment.environment.name": APP_ENV, "service.version": RELEASE_SHA },
    // Visitors must not choose our trace IDs, so ignore the ones they send.
    propagators: ["none"],
    spanProcessors: OTEL_EXPORTER_OTLP_ENDPOINT
      ? [new SafeSpans(), new SendWithRequest(exporterTo(OTEL_EXPORTER_OTLP_ENDPOINT))]
      : [],
  });
}

/**
 * Times a step, such as a query or a call to a provider, inside the current request's trace.
 * Write the name in the code. Never build it from a person's data.
 */
export function traced<Result>(name: `${string}.${string}`, work: () => Promise<Result>): Promise<Result> {
  return trace.getTracer("dse").startActiveSpan(name, async (span) => {
    try {
      return await work();
    } catch (error) {
      const { name: kind, code } = describeError(error);
      span.setAttribute("error.type", code ?? kind);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

/**
 * Everything a trace may say about a step, besides its name and times. Before adding one, check that it can
 * never hold a name, contact detail, credential, learner's work or payment detail.
 */
const safeAttributes = [
  "app.request_id",
  "error.type",
  "exception.type",
  "http.method",
  "http.route", // The pattern. `http.target` is the address that was asked for.
  "http.status_code",
  "net.peer.name",
  "next.route",
  "next.span_type",
];

const onlySafe = (attributes: Attributes = {}): Attributes =>
  Object.fromEntries(Object.entries(attributes).filter(([name]) => safeAttributes.includes(name)));

type Writable<Type> = { -readonly [Key in keyof Type]: Type[Key] };

/** Next.js records addresses and error messages, which can hold people's data. This removes them before sending. */
export class SafeSpans implements SpanProcessor {
  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    const writable: Writable<ReadableSpan> = span;
    // A call to another server is named after its full address.
    if ("http.url" in span.attributes) writable.name = `fetch ${span.attributes["http.method"]}`;
    writable.attributes = onlySafe(span.attributes);
    writable.events = span.events.map((event) => ({ ...event, attributes: onlySafe(event.attributes) }));
    writable.status = { code: span.status.code };
  }

  async forceFlush(): Promise<void> {}
  async shutdown(): Promise<void> {}
}

/** The headers setting is a list such as `authorization=Bearer%20abc,team=dse`. */
function exporterTo(address: string): SpanExporter {
  const headers = (process.env.OTEL_EXPORTER_OTLP_HEADERS ?? "")
    .split(",")
    .filter((pair) => pair.includes("="))
    .map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)] as const)
    .map(([name, value]) => [name.trim(), decodeURIComponent(value.trim())]);
  return new OTLPHttpProtoTraceExporter({
    url: `${address.replace(/\/$/, "")}/v1/traces`,
    headers: Object.fromEntries(headers),
  });
}

/**
 * Sends each trace as soon as its request ends. Cloudflare stops a request's timers and connections with the
 * request, so the usual way, one queue shared by every request, sends nothing there.
 */
export class SendWithRequest implements SpanProcessor {
  private readonly open = new Map<string, { first: string; batch: BatchSpanProcessor }>();

  constructor(private readonly exporter: SpanExporter) {}

  onStart(span: Span): void {
    const { traceId, spanId } = span.spanContext();
    if (span.parentSpanContext) return;
    this.open.set(traceId, { first: spanId, batch: new BatchSpanProcessor(this.exporter) });
  }

  onEnd(span: ReadableSpan): void {
    const { traceId, spanId } = span.spanContext();
    const request = this.open.get(traceId);
    if (!request) return; // The request has already ended.
    request.batch.onEnd(span);
    if (spanId !== request.first) return;
    this.open.delete(traceId);
    const sending = request.batch.forceFlush();
    // Keeps the request open until the trace is sent. The visitor already has the answer.
    cloudflareRequest()?.waitUntil(sending);
  }

  async forceFlush(): Promise<void> {
    await Promise.all([...this.open.values()].map(({ batch }) => batch.forceFlush()));
  }

  async shutdown(): Promise<void> {
    await this.forceFlush();
  }
}
