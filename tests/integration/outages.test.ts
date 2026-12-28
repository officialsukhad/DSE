import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { cartSchema, orderSchema, paymentPageSchema } from "../../src/contracts/commerce";
import { recordTraces, SafeSpans, traced } from "../../src/server/tracing";
import { readSimulatedMessages } from "../support/simulated-messages";
import { messageAbout, signatureOf } from "../support/simulated-payments";
import { type Browser, logLines, origin, registerFully, startServer, type TestServer } from "./browser";
import { paidOrder, publicCourse, publishRefundTerms } from "./order-records";
import { read, refusal } from "./publishing-people";
import { idOf } from "./staff-people";

/** Stands in for a payment company with a bad hour. */
const company = vi.hoisted(() => ({ isDown: false, asked: 0 }));
vi.mock("../../src/server/payments/simulated", async (original) => {
  const { simulatedCompany } = await original<typeof import("../../src/server/payments/simulated")>();
  return {
    simulatedCompany: () => {
      const real = simulatedCompany();
      return {
        ...real,
        createPage: (request: Parameters<typeof real.createPage>[0]) => {
          company.asked += 1;
          return company.isDown ? Promise.reject(new Error("made-up fault")) : real.createPage(request);
        },
      };
    },
  };
});

const email = "outage-buyer@example.invalid";
const query = "?locale=en";
let server: TestServer;
let student: Browser;
let person: string;

beforeAll(async () => {
  server = await startServer();
  await publishRefundTerms(server);
  student = await registerFully(server, email);
  person = await idOf(server, email);
});
afterEach(() => void vi.restoreAllMocks());
afterAll(() => server?.stop());

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
const paused = (name: string) => logLines.filter((line) => line.includes("company.paused") && line.includes(name)).length;
/** Only the clock of the web server goes on. */
const afterSeconds = (seconds: number) => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now + seconds * 1000);
};
const buy = async (course: string) => {
  await read(cartSchema, student, "PUT /cart/items/[id]", { list: "items", batches: [] }, { id: course, query });
  const { quote } = await read(cartSchema, student, "GET /cart", undefined, { query });
  return student.send("POST /checkout", { quote, locale: "en" });
};
const say = async (url: string) => {
  const body = JSON.stringify(messageAbout(url, "paid"));
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  return POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, "made-up-secret-for-tests-made-up-secret") }));
};

it("keeps every email while the email company is down, asks it only a few times, and sends each once when it is back", async () => {
  await run();
  await server.sql("delete from app.outbox");
  const course = await publicCourse(server);
  const orders: string[] = [];
  for (let count = 0; count < 12; count += 1) orders.push((await paidOrder(server, person, [{ course }])).id);
  const folder = process.env.SIMULATED_MESSAGES_DIR!;
  const broken = join(folder, "not-a-folder");
  writeFileSync(broken, "");
  process.env.SIMULATED_MESSAGES_DIR = broken;
  const tries = () => server.sql<{ tries: number; waiting: number }>("select sum(attempts)::int as tries, count(*) filter (where done_at is null and set_aside_at is null)::int as waiting from app.outbox");
  try {
    await run();
    // Five found out. The other seven lost no try.
    expect(await tries()).toEqual([{ tries: 5, waiting: 12 }]);
    expect(paused("email")).toBe(1);
    await server.sql("update app.outbox set due_at = clock_timestamp()");
    await run();
    expect(await tries()).toEqual([{ tries: 5, waiting: 12 }]);
    // After the pause one more finds out.
    afterSeconds(31);
    await server.sql("update app.outbox set due_at = clock_timestamp()");
    await run();
    expect(await tries()).toEqual([{ tries: 6, waiting: 12 }]);
  } finally {
    process.env.SIMULATED_MESSAGES_DIR = folder;
  }
  vi.restoreAllMocks();
  afterSeconds(100);
  await server.sql("update app.outbox set due_at = clock_timestamp()");
  await run();
  expect(await tries()).toEqual([{ tries: 18, waiting: 0 }]);
  const sent = readSimulatedMessages(folder, email).flatMap((message) => ("orderId" in message ? [message.orderId] : []));
  expect(sent.sort()).toEqual([...orders].sort());
});

it("answers at once while the payment company is down, and keeps the order for a later try", async () => {
  await server.sql("delete from identity.attempts");
  company.isDown = true;
  expect(await refusal(buy(await publicCourse(server)))).toBe("PROVIDER_UNAVAILABLE");
  const [order] = await server.sql<{ id: string }>("select id from app.orders where person_id = $1 and state = 'awaitingPayment'", [person]);
  const pay = () => student.send("POST /orders/[id]/pay", undefined, { id: order!.id });
  for (let count = 0; count < 4; count += 1) expect(await refusal(pay())).toBe("PROVIDER_UNAVAILABLE");
  expect(company.asked).toBe(5);
  await server.sql("delete from identity.attempts");
  const answers = await Promise.all(Array.from({ length: 5 }, pay));
  expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(503));
  expect(company.asked).toBe(5);

  company.isDown = false;
  await server.sql("delete from identity.attempts");
  afterSeconds(31);
  const reply = await pay();
  expect(reply.status, await reply.clone().text()).toBe(200);
  const { url } = paymentPageSchema.parse(await reply.json());
  expect(await server.sql("select count(distinct id)::int as payments from app.payments where order_id = $1", [order!.id])).toEqual([{ payments: 1 }]);
  vi.restoreAllMocks();
  expect((await say(url)).status).toBe(200);
  expect((await read(orderSchema, student, "GET /orders/[id]", undefined, { id: order!.id, query })).state).toBe("paid");
});

it("can be followed from the checkout to the receipt and its email, with nothing about the person", async () => {
  await run();
  await server.sql("delete from identity.attempts");
  const exporter = new InMemorySpanExporter();
  recordTraces([new SafeSpans(), new SimpleSpanProcessor(exporter)]);
  let order = "";
  // In life the company's message and the job are requests of their own. Here one step holds them all.
  await traced("test.journey", async () => {
    const page = paymentPageSchema.parse(await (await buy(await publicCourse(server))).json());
    order = page.orderId;
    expect((await say(page.url)).status).toBe(200);
    await run();
  });
  expect((await read(orderSchema, student, "GET /orders/[id]", undefined, { id: order, query })).receipts).toHaveLength(1);
  // The receipt's email may still be on its way in the work that the message started.
  await vi.waitFor(() => expect(exporter.getFinishedSpans().map(({ name }) => name)).toContain("messages.email"));
  await vi.waitFor(async () => expect(await server.sql("select id from app.outbox where done_at is null")).toEqual([]));
  const spans = exporter.getFinishedSpans();
  const root = spans.find(({ name }) => name === "test.journey")!;
  const journey = spans.filter((span) => span.spanContext().traceId === root.spanContext().traceId);
  const names = journey.map(({ name }) => name);
  expect(names).toEqual(expect.arrayContaining(["database.asPerson", "payments.createPage", "payments.apply", "jobs.run", "messages.email"]));
  const written = JSON.stringify(journey.map(({ name, attributes, events, status }) => ({ name, attributes, events, status })));
  for (const secret of [email, person, order, "HKD", "Example"]) expect(written).not.toContain(secret);
});
