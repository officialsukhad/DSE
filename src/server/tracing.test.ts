import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SafeSpans, SendWithRequest, traced } from "./tracing";

const secret = "chan.tai.man@example.com";
const exporter = new InMemorySpanExporter();

beforeAll(() => {
  const provider = new BasicTracerProvider({ spanProcessors: [new SafeSpans(), new SimpleSpanProcessor(exporter)] });
  trace.setGlobalTracerProvider(provider);
});
afterEach(() => exporter.reset());

function sent() {
  const spans = exporter.getFinishedSpans();
  expect(spans).toHaveLength(1);
  return spans[0]!;
}

/** Everything that leaves the server about a step. */
const contents = ({ name, attributes, events, status }: ReturnType<typeof sent>) =>
  JSON.stringify({ name, attributes, events, status });

describe("traces", () => {
  it("keep a request's route and drop the address that was asked for", () => {
    const attributes = { "http.route": "/[locale]", "http.status_code": 200, "http.target": `/en?email=${secret}` };
    trace.getTracer("next.js").startSpan("GET /[locale]", { attributes }).end();
    expect(sent().attributes).toEqual({ "http.route": "/[locale]", "http.status_code": 200 });
    expect(sent().name).toBe("GET /[locale]");
  });

  it("drop the address of a call to another server, but keep which server it was", () => {
    const url = `https://sms.example/send?to=${secret}`;
    const attributes = { "http.method": "POST", "http.url": url, "net.peer.name": "sms.example" };
    trace.getTracer("next.js").startSpan(`fetch POST ${url}`, { attributes }).end();
    expect(sent().name).toBe("fetch POST");
    expect(sent().attributes).toEqual({ "http.method": "POST", "net.peer.name": "sms.example" });
  });

  it("drop an error's message and stack", () => {
    const span = trace.getTracer("next.js").startSpan("render");
    span.recordException(new TypeError(secret));
    span.setStatus({ code: SpanStatusCode.ERROR, message: secret });
    span.end();
    expect(contents(sent())).not.toContain(secret);
    expect(sent().events[0]!.attributes).toEqual({ "exception.type": "TypeError" });
    expect(sent().status).toEqual({ code: SpanStatusCode.ERROR });
  });

  it("time a step and pass its result on", async () => {
    await expect(traced("database.query", async () => 7)).resolves.toBe(7);
    expect(sent().name).toBe("database.query");
  });

  it("record a failed step by its code and pass the error on", async () => {
    const error = Object.assign(new Error(secret), { code: "ECONNREFUSED" });
    await expect(traced("database.query", () => Promise.reject(error))).rejects.toBe(error);
    expect(sent().attributes).toEqual({ "error.type": "ECONNREFUSED" });
    expect(contents(sent())).not.toContain(secret);
    expect(trace.getSpan(context.active())).toBeUndefined();
  });
});

describe("sending", () => {
  it("sends one trace when its request ends, with every step", async () => {
    const received = new InMemorySpanExporter();
    const tracer = new BasicTracerProvider({ spanProcessors: [new SendWithRequest(received)] }).getTracer("test");
    const request = tracer.startSpan("GET /api/v1/health");
    const other = tracer.startSpan("GET /en");
    tracer.startSpan("database.query", {}, trace.setSpan(context.active(), request)).end();
    expect(received.getFinishedSpans()).toHaveLength(0);
    request.end();
    await vi.waitFor(() => expect(received.getFinishedSpans()).toHaveLength(2));
    expect(received.getFinishedSpans().map(({ name }) => name)).toEqual(["database.query", "GET /api/v1/health"]);
    other.end();
    await vi.waitFor(() => expect(received.getFinishedSpans()).toHaveLength(3));
  });
});
