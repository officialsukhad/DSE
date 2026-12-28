import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { alertRecipientsSchema, alertSchema, alertsResponseSchema, drillSchema, drillsResponseSchema, measureKeys, measures, measureSchema, siteHealthSchema, type Alert, type MeasureKey } from "../../src/contracts/monitoring";
import { withClient } from "../../scripts/db/bootstrap";
import { readSimulatedMessages } from "../support/simulated-messages";
import { Browser, logLines, registerFully, startServer, type Address, type TestServer } from "./browser";
import { paidOrder, publicCourse, student } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let other: Staff;
const reason = "Made up";

beforeAll(async () => {
  server = await startServer();
  [admin, other] = [await staffMember(server, "health-admin@example.invalid", "admin"), await staffMember(server, "health-other@example.invalid", "admin")];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from app.site_alerts");
  await server.sql("delete from app.site_minutes");
  await server.sql("update app.site_measures set missing_since = null, value = null, measured_at = null");
  await server.sql("delete from app.outbox");
});

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
/** As if a minute, or a quarter of an hour, went by. */
const wait = () => server.sql("update app.site_watch set measured_at = null, slow_at = null");
async function health() {
  await wait();
  return read(siteHealthSchema, admin.browser, "GET /site-health");
}
const figure = async (key: MeasureKey) => (await health()).measures.find((each) => each.key === key)!;
const alerts = async (query = "") => (await read(alertsResponseSchema, admin.browser, "GET /alerts", undefined, { query })).items;
const about = async (key: MeasureKey) => (await alerts()).filter(({ measure }) => measure === key);
const act = ({ id, version }: Alert, action: "see" | "close", key?: string) => admin.browser.send("POST /alerts/[id]/actions", { action, version, ...(action === "close" ? { note: reason } : {}) }, { id, key });
const told = (email: string) => readSimulatedMessages(server.messages, email).filter(({ kind }) => kind === "siteAlert");
/** Six emails that could not be sent. */
async function breakDeliveries() {
  await server.sql(`select app.write_letter('siteAlert', 'alert', gen_random_uuid(), 'made-up@example.invalid', '{}') from generate_series(1, 6)`);
  await server.sql("update app.outbox set set_aside_at = now(), problem = 'sendFailed' where letter_id in (select id from app.letters where email = 'made-up@example.invalid')");
}
const repair = () => server.sql("delete from app.outbox where set_aside_at is not null");

describe("the figures", () => {
  it("shows every one with its first limit, and says what it cannot know", async () => {
    const { measures: shown } = await health();
    expect(shown.map(({ key }) => key)).toEqual(measureKeys);
    for (const { key, limit, state, value } of shown) {
      expect(limit, key).toBe(measures[key].limit);
      expect(state, key).toBe(value === null ? "unknown" : "good");
    }
    expect(shown.filter(({ value }) => value === null).map(({ key }) => key)).toEqual(expect.arrayContaining(["videoErrors", "backupAge", "providerCosts", "marksNotReleased"]));
    expect(shown.find(({ key }) => key === "databaseConnections")!.value).toBeGreaterThan(0);
  });

  it("groups times as the database does", async () => {
    const { timeBounds } = await import("../../src/server/monitoring/figures");
    const [row] = await server.sql<{ bounds: number[] }>("select app.time_bounds() as bounds");
    expect(row!.bounds).toEqual([...timeBounds]);
  });

  it("finds the time that 95 of 100 stay below, and says nothing from fewer than 20", async () => {
    const { countRequest } = await import("../../src/server/monitoring/figures");
    for (let count = 0; count < 19; count += 1) countRequest("GET /api/v1/courses", 90, undefined);
    expect((await figure("readTime")).value).toBeNull();
    for (let count = 0; count < 75; count += 1) countRequest("GET /api/v1/courses", 90, undefined);
    for (let count = 0; count < 6; count += 1) countRequest("GET /api/v1/courses", 1100, undefined);
    const { value, state } = await figure("readTime");
    expect(value).toBeGreaterThanOrEqual(1000);
    expect(value).toBeLessThanOrEqual(1250);
    expect(state).toBe("over");
  });

  it("does not count a payment or a file as an ordinary save", async () => {
    const { countRequest } = await import("../../src/server/monitoring/figures");
    for (let count = 0; count < 30; count += 1) {
      countRequest("POST /api/v1/orders", 9000, undefined);
      countRequest("POST /api/v1/files", 9000, undefined);
      countRequest("PUT /api/v1/attempts/[id]/answers/[partId]", 120, undefined);
    }
    expect((await figure("saveTime")).value).toBeLessThanOrEqual(150);
  });

  it("counts faults of ours, and never a refusal that was meant", async () => {
    const { countRequest } = await import("../../src/server/monitoring/figures");
    for (let count = 0; count < 95; count += 1) countRequest("GET /api/v1/viewer", 10, "UNAUTHENTICATED");
    for (let count = 0; count < 4; count += 1) countRequest("GET /api/v1/viewer", 10, "INTERNAL");
    countRequest("PUT /api/v1/attempts/[id]/answers/[partId]", 10, "TIMEOUT");
    const { measures: shown } = await health();
    const rate = shown.find(({ key }) => key === "errorRate")!.value!;
    // Whoever asks is counted as well.
    expect(rate).toBeGreaterThan(300);
    expect(rate).toBeLessThanOrEqual(500);
    expect(shown.find(({ key }) => key === "failedAnswerSaves")).toMatchObject({ value: 1, state: "over" });
  });

  it("finds an order that was paid and gave nothing", async () => {
    const person = await student(server);
    const { id: orderId } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    expect((await figure("paidWithoutAccess")).value).toBe(0);
    await server.sql("alter table app.course_access disable trigger user");
    await server.sql("alter table app.orders disable trigger user");
    await server.sql("update app.orders set paid_at = now() - interval '6 minutes' where id = $1", [orderId]);
    await server.sql("delete from app.course_access where line_id in (select id from app.order_lines where order_id = $1)", [orderId]);
    expect(await figure("paidWithoutAccess")).toMatchObject({ value: 1, state: "over" });
    await server.sql("update app.orders set paid_at = now() where id = $1", [orderId]);
    await server.sql("alter table app.orders enable trigger user");
    await server.sql("alter table app.course_access enable trigger user");
  });

  it("has nothing about who asked for what", async () => {
    await read(siteHealthSchema, admin.browser, "GET /site-health");
    const columns = await server.sql<{ name: string }>("select column_name as name from information_schema.columns where table_schema = 'app' and table_name in ('site_minutes', 'site_measures', 'site_measure_hours')");
    expect(columns.map(({ name }) => name).sort()).toEqual(
      ["cache_hits", "cache_misses", "errors", "hour", "highest", "is_slow", "key", "key", "limit_value", "lost_answers", "measured_at", "minute", "missing_since", "place", "reads", "requests", "saves", "value", "version"].sort());
  });

  it("lets a Super admin change a limit, with proof and a reason", async () => {
    const before = await figure("queueLength");
    const send = (changes: object = {}) => admin.browser.send("PUT /site-health/limits/[key]", { version: before.version, limit: 300, reason, ...changes }, { parts: { key: "queueLength" } });
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day'");
    expect(await refusal(send())).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    expect(measureSchema.parse(await (await send()).json())).toMatchObject({ limit: 300, version: before.version + 1 });
    expect(await refusal(send())).toBe("CONFLICT");
    expect(await refusal(admin.browser.send("PUT /site-health/limits/[key]", { version: 1, limit: 300, reason }, { parts: { key: "madeUp" } }))).toBe("NOT_FOUND");
    const [event] = await server.sql<{ changes: unknown }>("select changes from app.audit_events where action = 'site.alertLimitChanged'");
    expect(event!.changes).toEqual([{ field: "limit", before: 200, after: 300 }]);
  });
});

describe("an alert", () => {
  it("is one for a route that became slow, however often it is measured", async () => {
    const inside = new URL(server.database.admin);
    inside.pathname = server.database.migration.pathname;
    const visitor = new Browser();
    await withClient(inside, async (client) => {
      await client.query("begin");
      await client.query("lock table app.course_versions in access exclusive mode");
      const asked = Array.from({ length: 24 }, (_, index) => visitor.send("GET /courses", undefined, { query: `?locale=en&q=slow${index}` }));
      await new Promise((resolve) => setTimeout(resolve, 900));
      await client.query("commit");
      for (const response of await Promise.all(asked)) expect(response.status).toBe(200);
    });
    for (let count = 0; count < 20; count += 1) await health();
    expect(await about("readTime")).toHaveLength(1);
  });

  it("is one when several servers measure at once", async () => {
    await breakDeliveries();
    await wait();
    const { addFigures } = await import("../../src/server/monitoring/figures");
    await Promise.all(Array.from({ length: 6 }, () => addFigures()));
    expect(await about("failedDeliveries")).toHaveLength(1);
  });

  it("tells everyone who may, reminds once when nobody looks, and ends by itself", async () => {
    await breakDeliveries();
    await health();
    await run();
    const [alert] = await about("failedDeliveries");
    expect(alert).toMatchObject({ state: "open", value: 6, limit: 5, toldCount: 2, endedAt: null, actions: ["see", "close"] });
    const ours = (email: string) => told(email).filter((message) => "alertId" in message && message.alertId === alert!.id);
    expect(ours(admin.email)).toMatchObject([{ measure: "failedDeliveries", isRehearsal: false, isReminder: false }]);
    expect(ours(other.email)).toHaveLength(1);

    await server.sql("update app.site_alerts set started_at = started_at - interval '31 minutes'");
    await run();
    await run();
    expect(ours(admin.email).map((message) => "isReminder" in message && message.isReminder)).toEqual([false, true]);

    await repair();
    await health();
    expect((await about("failedDeliveries"))[0]!.endedAt).toBeNull();
    await server.sql("update app.site_alerts set good_since = good_since - interval '11 minutes'");
    await health();
    expect((await about("failedDeliveries"))[0]).toMatchObject({ state: "open", endedAt: expect.any(String) as string });

    // Over again is another time.
    await breakDeliveries();
    await health();
    expect(await about("failedDeliveries")).toHaveLength(2);
    await repair();
  });

  it("comes for a figure that stopped, after half an hour, and never for one that never came", async () => {
    await health();
    await server.sql("alter table app.outbox rename to outbox_gone");
    try {
      expect(await figure("queueLength")).toMatchObject({ value: null, state: "unknown" });
      expect(await about("queueLength")).toEqual([]);
      await server.sql("update app.site_measures set missing_since = missing_since - interval '31 minutes' where missing_since is not null");
    } finally {
      await server.sql("alter table app.outbox_gone rename to outbox");
    }
    // Read again it is good, so nobody is told of what is over.
    expect((await figure("queueLength")).value).toBe(0);
    expect(await about("videoErrors")).toEqual([]);

    await server.sql("create or replace function app.read_measure(p_key text) returns bigint language plpgsql stable security definer set search_path = '' as $$ begin raise exception 'made up'; end $$");
    await server.sql("update app.site_measures set measured_at = now(), missing_since = now() - interval '31 minutes' where key = 'queueAge'");
    await health();
    await health();
    expect(await about("queueAge")).toMatchObject([{ value: null, endedAt: null }]);
    expect(await about("videoErrors")).toEqual([]);
  });
});

describe("what staff do", () => {
  it("rehearses an alert that says so, reaches people and ends at once", async () => {
    const key = crypto.randomUUID();
    const start = () => read(alertSchema, admin.browser, "POST /alerts/drill", { measure: "backupAge" }, { key });
    const alert = await start();
    expect(alert).toMatchObject({ isDrill: true, state: "open", toldCount: 2, endedAt: expect.any(String) as string });
    expect((await start()).id).toBe(alert.id);
    await run();
    // The request woke the jobs too, so that run may be the one that is sending it just now.
    await expect.poll(() => told(other.email).filter((message) => "alertId" in message && message.alertId === alert.id)).toMatchObject([{ isRehearsal: true, measure: "backupAge" }]);
  });

  it("sees one and closes it with a note, each once", async () => {
    const alert = await read(alertSchema, admin.browser, "POST /alerts/drill", { measure: "queueAge" });
    const key = crypto.randomUUID();
    const seen = alertSchema.parse(await (await act(alert, "see", key)).json());
    expect(seen).toMatchObject({ state: "seen", seenAt: expect.any(String) as string, note: null, actions: ["close"] });
    expect(seen.seenBy).not.toBeNull();
    expect((await act(alert, "see", key)).ok).toBe(true);
    expect(await refusal(act(alert, "close"))).toBe("CONFLICT");
    expect(await refusal(act(seen, "see"))).toBe("ACTION_FORBIDDEN");
    expect(alertSchema.parse(await (await act(seen, "close")).json())).toMatchObject({ state: "closed", note: reason, actions: [] });
    expect((await alerts("?state=closed")).map(({ id }) => id)).toEqual([alert.id]);
    expect(await alerts("?state=open")).toEqual([]);
    expect(await refusal(admin.browser.send("POST /alerts/[id]/actions", { action: "see", version: 1 }, { id: crypto.randomUUID() }))).toBe("NOT_FOUND");
  });

  it("chooses who is told", async () => {
    const people = () => read(alertRecipientsSchema, admin.browser, "GET /alert-recipients");
    const first = await people();
    expect(first.people.map(({ id, isTold }) => [id, isTold]).sort()).toEqual([[admin.id, true], [other.id, true]].sort());
    const choose = (toldIds: string[], version: number) => admin.browser.send("PUT /alert-recipients", { version, toldIds, reason });
    const learner = await student(server);
    expect(await refusal(choose([learner], first.version))).toContain("VALIDATION_FAILED");
    const chosen = alertRecipientsSchema.parse(await (await choose([other.id], first.version)).json());
    expect(chosen.people.find(({ id }) => id === admin.id)!.isTold).toBe(false);
    expect(await refusal(choose([admin.id], first.version))).toBe("CONFLICT");
    expect((await read(alertSchema, admin.browser, "POST /alerts/drill", { measure: "queueAge" })).toldCount).toBe(1);

    // Whoever was chosen and may no longer look after the site leaves nobody, so everyone is told.
    await server.sql("update app.workspace_access set workspace = 'support' where person_id = $1", [other.id]);
    const after = await people();
    expect(after.people).toMatchObject([{ id: admin.id, isTold: true }]);
    await server.sql("update app.workspace_access set workspace = 'admin' where person_id = $1", [other.id]);
  });

  it("writes down rehearsals, and never one that passed and took too long", async () => {
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    const restore = { kind: "restore", ranOn: today, hasPassed: true, minutesToReturn: 30, minutesOfLoss: 10, learners: null, note: reason };
    const drill = await read(drillSchema, admin.browser, "POST /drills", restore);
    expect(drill).toMatchObject({ kind: "restore", ranOn: today, minutesToReturn: 30 });
    expect((await admin.browser.send("POST /drills", { ...restore, minutesToReturn: 500 })).status).toBe(422);
    expect(await refusal(admin.browser.send("POST /drills", { ...restore, ranOn: "2099-01-01" }))).toContain("ranOn");
    await expect(server.sql("update app.drills set note = 'other'")).rejects.toThrow("cannot be changed");
    const { items } = await read(drillsResponseSchema, admin.browser, "GET /drills");
    expect(items.map(({ id }) => id)).toEqual([drill.id]);
  });

  it("is not for a student", async () => {
    const browser = await registerFully(server, "health-student@example.invalid");
    for (const address of ["GET /site-health", "GET /alerts", "GET /alert-recipients", "GET /drills"] as Address[]) expect(await refusal(browser.send(address)), address).toBe("FORBIDDEN");
    expect(logLines.filter((line) => line.includes("health-student"))).toEqual([]);
  });
});
