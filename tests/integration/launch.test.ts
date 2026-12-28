import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { availabilityResponseSchema } from "../../src/contracts/auth";
import { cartSchema, orderSchema, paymentPageSchema } from "../../src/contracts/commerce";
import {
  launchCheckKeys, launchChecks, launchCheckSchema, launchChecksResponseSchema, launchIssueSchema, launchIssuesResponseSchema, launchSchema, pilotLearnerSchema, pilotLearnersResponseSchema, releaseRecordSchema, releaseSchema,
  releasesResponseSchema, switchKeys, type Launch, type LaunchCheckKey,
} from "../../src/contracts/launch";
import { drillSchema } from "../../src/contracts/monitoring";
import { messageAbout, signatureOf } from "../support/simulated-payments";
import { waitForCode } from "../support/simulated-messages";
import { Browser, registerFully, registration, startServer, type TestServer } from "./browser";
import { publicCourse, publishRefundTerms } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let pilotCourse: string;
let otherCourse: string;
let insider: Browser;
let outsider: Browser;
let insiderId: string;
const secret = "made-up-secret-for-tests-made-up-secret";
const reason = "Made up";
const today = (days = 0) => new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  server = await startServer({ LAUNCH_GATE: "true" });
  await publishRefundTerms(server);
  admin = await staffMember(server, "launch-admin@example.invalid", "admin");
  [pilotCourse, otherCourse] = [await publicCourse(server), await publicCourse(server)];
  [insider, outsider] = [await registerFully(server, "launch-insider@example.invalid"), await registerFully(server, "launch-outsider@example.invalid")];
  insiderId = await idOf(server, "launch-insider@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from identity.attempts");
});

const launch = () => read(launchSchema, admin.browser, "GET /launch");
async function set(address: "PUT /launch/scope" | "POST /launch/agreements" | "POST /launch/stage" | "POST /launch/pause", body: object): Promise<Response> {
  return admin.browser.send(address, { version: (await launch()).version, ...body });
}
const good = async (response: Promise<Response>): Promise<Launch> => {
  const found = await response;
  if (!found.ok) throw new Error(await refusal(found));
  return launchSchema.parse(await found.json());
};
const scope = (changes: object = {}) => set("PUT /launch/scope", { courseId: pilotCourse, maximumLearners: 1, from: today(-1), to: today(), purpose: "Made up", ...changes });
const agree = (role: "client" | "owner", name: string, stage: "pilot" | "open" = "pilot") => set("POST /launch/agreements", { stage, role, name, evidence: "Said in a made-up meeting" });
const goOn = (stage: "pilot" | "open") => set("POST /launch/stage", { stage, reason });
const pause = (isPaused: boolean) => set("POST /launch/pause", { isPaused, reason });
const checks = async () => (await read(launchChecksResponseSchema, admin.browser, "GET /launch-checks")).items;
async function check(key: LaunchCheckKey, state: "passed" | "failed" = "passed") {
  const { version } = (await checks()).find((each) => each.key === key)!;
  return admin.browser.send("PUT /launch-checks/[key]", { version, state, evidence: "Tried it" }, { parts: { key } });
}
const drill = (kind: "restore" | "alert" | "load", hasPassed = true) =>
  read(drillSchema, admin.browser, "POST /drills", { kind, ranOn: today(), hasPassed, minutesToReturn: kind === "restore" ? 5 : null, minutesOfLoss: kind === "restore" ? 5 : null, learners: kind === "load" ? 50 : null, note: reason });
const passAll = (needed: "pilot" | "open") =>
  server.sql("update app.launch_checks set state = 'passed', evidence = 'Made up', written_at = now(), version = version + 1 where needed_for = $1", [needed]);

const fill = async (browser: Browser, course: string) => {
  await server.sql("delete from app.cart_items");
  return read(cartSchema, browser, "PUT /cart/items/[id]", { list: "items", batches: [] }, { id: course, query: "?locale=en" });
};
/** Asks for the payment page with a quote that was right, whatever the cart says about being open. */
async function buy(browser: Browser, course: string): Promise<Response> {
  const cart = await fill(browser, course);
  return browser.send("POST /checkout", { quote: cart.quote ?? "x".repeat(20), locale: "en" });
}
const isOpenFor = async (browser: Browser, course: string) => (await fill(browser, course)).checkout.isOpen;
async function say(url: string) {
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  const body = JSON.stringify(messageAbout(url, "paid"));
  return POST(new Request("http://localhost:3000/api/v1/payment-messages", { method: "POST", body, headers: signatureOf(body, secret) }));
}
const setStage = (stage: string, changes = "is_paused = false") => server.sql(`update app.launch set stage = $1, ${changes}`, [stage]);

describe("the way to the launch", () => {
  it("starts closed, and says everything that is missing", async () => {
    const first = await launch();
    expect(first).toMatchObject({ stage: "building", isEnforced: true, isPaused: false, scope: null, next: "pilot", agreements: [], blockers: ["checksMissing", "noScope", "notAgreed"], actions: ["editScope", "agree", "pause"] });
    expect((await checks()).map(({ key }) => key)).toEqual(launchCheckKeys);
    const needed = await server.sql<{ key: string; needed_for: string }>("select key, needed_for from app.launch_checks order by place");
    expect(Object.fromEntries(needed.map(({ key, needed_for: stage }) => [key, stage]))).toEqual(launchChecks);
    expect(await refusal(goOn("pilot"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(goOn("open"))).toBe("ACTION_FORBIDDEN");
  });

  it("takes the scope of the pilot, and refuses one that cannot be", async () => {
    expect(await refusal(scope({ courseId: randomUUID() }))).toContain("courseId");
    expect(await refusal(scope({ from: today(-3), to: today(-2) }))).toContain("to");
    const saved = await good(scope());
    expect(saved.scope).toMatchObject({ course: { id: pilotCourse }, maximumLearners: 1, from: today(-1), to: today() });
    expect(await refusal(admin.browser.send("PUT /launch/scope", { version: 1, courseId: pilotCourse, maximumLearners: 1, from: today(), to: today(), purpose: reason }))).toBe("CONFLICT");
  });

  it("needs a rehearsal before anybody says that one passed", async () => {
    expect(await refusal(check("backupRestored"))).toBe("ACTION_FORBIDDEN");
    await drill("restore", false);
    expect(await refusal(check("backupRestored"))).toBe("ACTION_FORBIDDEN");
    await drill("restore");
    expect(launchCheckSchema.parse(await (await check("backupRestored")).json())).toMatchObject({ state: "passed", version: 1, evidence: "Tried it" });
    expect(await refusal(admin.browser.send("PUT /launch-checks/[key]", { version: 0, state: "passed", evidence: "x" }, { parts: { key: "backupRestored" } }))).toBe("CONFLICT");
    expect(await refusal(admin.browser.send("PUT /launch-checks/[key]", { version: 0, state: "passed", evidence: "x" }, { parts: { key: "W10" } }))).toBe("NOT_FOUND");
  });

  it("needs two people, and takes their word back when what they agreed to changes", async () => {
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day'");
    expect(await refusal(agree("owner", "Made Up"))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    expect((await good(agree("owner", "Made Up"))).agreements).toMatchObject([{ role: "owner", name: "Made Up" }]);
    for (const same of ["Made Up", " made  UP", "ＭＡＤＥ Up"]) expect(await refusal(agree("client", same))).toMatch(/name/);
    expect(await refusal(agree("owner", "Someone Else"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(agree("client", "Someone Else", "open"))).toBe("ACTION_FORBIDDEN");
    const both = await good(agree("client", "Someone Else"));
    expect(both.blockers).not.toContain("notAgreed");
    expect(both.actions).not.toContain("agree");

    await check("W01", "failed");
    expect(await launch()).toMatchObject({ agreements: [], blockers: ["checksMissing", "checksFailed", "notAgreed"] });
    await agree("owner", "Made Up");
    // One that only the last stage needs changes nothing here.
    await check("W03");
    expect((await launch()).agreements).toHaveLength(1);
    await good(scope({ purpose: "Another" }));
    expect((await launch()).agreements).toEqual([]);
    expect(await server.sql("select from app.launch_agreements")).toHaveLength(3);
  });

  it("is stopped by a blocking fault until someone tried it again", async () => {
    await passAll("pilot");
    await good(agree("owner", "Made Up"));
    await good(agree("client", "Someone Else"));
    const issue = await read(launchIssueSchema, admin.browser, "POST /launch-issues", { title: "Made up", details: "Made up", severity: "blocking", check: "W01" });
    expect(issue).toMatchObject({ number: 1, state: "open", version: 1 });
    const save = (version: number, changes: object) => admin.browser.send("PUT /launch-issues/[id]", { version, severity: "blocking", state: "open", note: reason, ...changes }, { id: issue.id });
    expect((await launch()).blockers).toEqual(["blockingIssues"]);
    expect((await save(1, { state: "accepted" })).status).toBe(422);
    expect((await save(1, { state: "fixed" })).ok).toBe(true);
    expect((await launch()).blockers).toEqual(["blockingIssues"]);
    expect(await refusal(goOn("pilot"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(save(1, { state: "checked" }))).toBe("CONFLICT");
    expect(launchIssueSchema.parse(await (await save(2, { state: "checked" })).json())).toMatchObject({ state: "checked", note: reason });
    expect((await launch()).actions).toContain("goOn");
    const { items } = await read(launchIssuesResponseSchema, admin.browser, "GET /launch-issues", undefined, { query: "?state=checked&severity=blocking" });
    expect(items.map(({ id }) => id)).toEqual([issue.id]);

    // Two at once: one of them is late.
    const { version } = await launch();
    const both = await Promise.all([1, 2].map(() => admin.browser.send("POST /launch/stage", { version, stage: "pilot", reason })));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await launch()).toMatchObject({ stage: "pilot", next: "open", agreements: [], blockers: ["checksMissing", "notAgreed", "pilotNotEnded"] });
    expect(await refusal(goOn("pilot"))).toBe("ACTION_FORBIDDEN");
  });

  it("opens only after the last day of the pilot", async () => {
    await passAll("open");
    await good(agree("owner", "Made Up", "open"));
    await good(agree("client", "Someone Else", "open"));
    expect((await launch()).blockers).toEqual(["pilotNotEnded"]);
    expect(await refusal(goOn("open"))).toBe("ACTION_FORBIDDEN");
    await server.sql("update app.launch set starts_on = starts_on - 5, ends_on = ends_on - 1 ");
    expect(await good(goOn("open"))).toMatchObject({ stage: "open", next: null, blockers: [], agreements: [], actions: ["pause"] });
    expect(await refusal(scope())).toBe("ACTION_FORBIDDEN");
    const kept = await server.sql("select action from app.audit_events where action = 'site.launchStageChanged'");
    expect(kept).toHaveLength(2);
  });
});

describe("who can buy", () => {
  beforeEach(async () => {
    await server.sql("delete from app.pilot_learners");
    await server.sql("update app.launch set course_id = $1, most_learners = 1, starts_on = $2, ends_on = $3, purpose = 'x'", [pilotCourse, today(-1), today(1)]);
  });
  const learner = (method: "PUT" | "DELETE", id: string) => admin.browser.send(`${method} /pilot-learners/[learnerId]`, undefined, { parts: { learnerId: id } });

  it("is nobody while the site is being built", async () => {
    await setStage("building");
    expect(await isOpenFor(insider, pilotCourse)).toBe(false);
    expect(await refusal(buy(insider, pilotCourse))).toBe("FEATURE_UNAVAILABLE");
    // People can register, because staff choose students of the pilot from them.
    expect((await read(availabilityResponseSchema, insider, "GET /auth/availability")).registration).toBe(true);
  });

  it("is the students of the pilot, for its course and on its days", async () => {
    await setStage("pilot");
    const added = pilotLearnerSchema.parse(await (await learner("PUT", insiderId)).json());
    expect(added).toMatchObject({ id: insiderId, email: "launch-insider@example.invalid", hasBought: false });
    expect((await learner("PUT", insiderId)).ok).toBe(true);
    expect(await refusal(learner("PUT", await idOf(server, "launch-outsider@example.invalid")))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(learner("PUT", admin.id))).toBe("NOT_FOUND");
    expect((await launch()).learners).toBe(1);

    expect(await isOpenFor(insider, pilotCourse)).toBe(true);
    expect(await isOpenFor(insider, otherCourse)).toBe(false);
    expect(await isOpenFor(outsider, pilotCourse)).toBe(false);
    for (const refused of [buy(outsider, pilotCourse), buy(insider, otherCourse)]) expect(await refusal(refused)).toBe("FEATURE_UNAVAILABLE");

    await server.sql("update app.launch set starts_on = $1, ends_on = $2", [today(1), today(2)]);
    expect(await refusal(buy(insider, pilotCourse))).toBe("FEATURE_UNAVAILABLE");
    await server.sql("update app.launch set starts_on = $1", [today(-1)]);
    const { orderId, url } = paymentPageSchema.parse(await (await buy(insider, pilotCourse)).json());

    // Off the list in the middle of it: the page that is open can be paid, and nothing new begins.
    expect((await learner("DELETE", insiderId)).status).toBe(204);
    expect(await refusal(insider.send("POST /orders/[id]/pay", undefined, { id: orderId }))).toBe("FEATURE_UNAVAILABLE");
    expect((await say(url)).status).toBe(200);
    expect(await read(orderSchema, insider, "GET /orders/[id]", undefined, { id: orderId, query: "?locale=en" })).toMatchObject({ state: "paid" });
    expect(await server.sql("select from app.course_access where person_id = $1 and withdrawn_at is null", [insiderId])).toHaveLength(1);
    await learner("PUT", insiderId);
    expect((await read(pilotLearnersResponseSchema, admin.browser, "GET /pilot-learners")).items).toMatchObject([{ id: insiderId, hasBought: true }]);
  });

  it("is refused at the last step too, for an order that was made before", async () => {
    await setStage("open");
    const { orderId } = paymentPageSchema.parse(await (await buy(outsider, otherCourse)).json());
    for (const stage of ["building", "pilot"]) {
      await setStage(stage);
      expect(await refusal(outsider.send("POST /orders/[id]/pay", undefined, { id: orderId }))).toBe("FEATURE_UNAVAILABLE");
    }
    await setStage("open");
    expect((await outsider.send("POST /orders/[id]/pay", undefined, { id: orderId })).ok).toBe(true);
    await outsider.send("POST /orders/[id]/cancel", undefined, { id: orderId });
  });

  it("is nobody new from the moment of a pause, also while the site is only to read", async () => {
    await setStage("open");
    const { url } = paymentPageSchema.parse(await (await buy(outsider, otherCourse)).json());
    const waiting = registration("launch-late@example.invalid");
    const { challengeId } = (await (await new Browser().send("POST /auth/register", waiting)).json()) as { challengeId: string };
    const code = await waitForCode(server.messages, waiting.email);

    await server.sql("update app.site_settings set maintenance = jsonb_set(maintenance, '{state}', '\"readOnly\"')");
    try {
      expect(await good(pause(true))).toMatchObject({ isPaused: true, actions: ["resume"] });
    } finally {
      await server.sql("update app.site_settings set maintenance = jsonb_set(maintenance, '{state}', '\"off\"')");
    }
    expect((await read(availabilityResponseSchema, outsider, "GET /auth/availability")).registration).toBe(false);
    expect(await refusal(new Browser().send("POST /auth/register", registration("launch-new@example.invalid")))).toBe("FEATURE_UNAVAILABLE");
    expect(await refusal(new Browser().send("POST /auth/register/confirm", { challengeId, code }))).toBe("FEATURE_UNAVAILABLE");
    expect(await refusal(buy(outsider, pilotCourse))).toBe("FEATURE_UNAVAILABLE");
    // What was started is finished.
    expect((await say(url)).status).toBe(200);
    expect(await server.sql("select from app.course_access where course_id = $1 and withdrawn_at is null", [otherCourse])).toHaveLength(1);
    // Whoever has an account goes on as before.
    expect((await new Browser().send("POST /auth/sign-in", { email: waiting.email, password: "wrong password here" })).status).toBeGreaterThan(399);

    expect(await good(pause(false))).toMatchObject({ isPaused: false });
    expect((await new Browser().send("POST /auth/register/confirm", { challengeId, code })).ok).toBe(true);
  });

  it("is everyone where the stages close nothing, and never in production", async () => {
    const { isLaunchEnforced } = await import("../../src/server/launch/gate");
    expect(isLaunchEnforced()).toBe(true);
    // Whoever forgets to say that the stages are off finds them on.
    const [row] = await server.sql<{ enforced: boolean }>("select app.is_launch_enforced() as enforced");
    expect(row!.enforced).toBe(true);
  });
});

describe("a release", () => {
  const sha = "a".repeat(40);
  const switches = switchKeys.map((key) => ({ key, isOn: key === "referrals" }));
  const write = async (deployment: string, version = sha, compatible: string[] = []) =>
    (await server.sql<{ id: string }>("select app.write_release($1, $2, 'Made Up', $3, $4) as id", [version, deployment, JSON.stringify(switches), compatible]))[0]!.id;
  const list = async () => (await read(releasesResponseSchema, admin.browser, "GET /releases")).items;
  const record = (id: string) => read(releaseRecordSchema, admin.browser, "GET /releases/[id]", undefined, { id });
  const goBack = async (deployment: string) => (await server.sql<{ outcome: string }>("select outcome from app.claim_way_back($1, true)", [deployment]))[0]!.outcome;

  it("keeps what was true at that moment", async () => {
    await setStage("pilot");
    const id = await write("made-up-1");
    expect(await write("made-up-1")).toBe(id);
    const before = await record(id);
    expect(before).toMatchObject({ stage: "pilot", scope: { course: { id: pilotCourse } }, previousSha: null, switches, openIssues: { blocking: 0 }, restore: { kind: "restore", hasPassed: true }, rollback: null });
    expect(before.checks.find(({ key }) => key === "W01")).toMatchObject({ state: "passed" });
    expect(before.checks.find(({ key }) => key === "backupRestored")!.byName).not.toBeNull();
    expect(before.migrations.length).toBeGreaterThan(40);

    await check("W01", "failed");
    await server.sql("update app.site_measures set limit_value = 1 where key = 'queueAge'");
    await setStage("open");
    expect(await record(id)).toEqual(before);
    await expect(server.sql("update app.releases set record = '{}'")).rejects.toThrow("cannot be changed");
    expect(await refusal(admin.browser.send("GET /releases/[id]", undefined, { id: randomUUID() }))).toBe("NOT_FOUND");
  });

  it("is looked at three times, each in its time and once", async () => {
    // Around midnight in Hong Kong the next working day would begin within the first 20 minutes.
    await server.sql("update app.site_settings set holidays = array[app.today_in_hong_kong(), app.today_in_hong_kong() + 1]");
    const [release] = await list();
    const id = release!.id;
    expect(release).toMatchObject({ sha, state: "live", approvedBy: "Made Up", reviews: [], dueReview: null });
    const review = async (point: string, key?: string) => admin.browser.send("POST /releases/[id]/reviews", { version: (await record(id)).release.version, point, isFine: true, note: reason }, { id, key });
    expect(await refusal(review("first15Minutes"))).toBe("ACTION_FORBIDDEN");
    const pass = (time: string) => server.sql("alter table app.releases disable trigger fixed").then(() => server.sql(`update app.releases set deployed_at = now() - interval '${time}' where id = $1`, [id])).then(() => server.sql("alter table app.releases enable trigger fixed"));
    await pass("20 minutes");
    expect((await list())[0]!.dueReview).toBe("first15Minutes");
    expect(releaseSchema.parse(await (await review("first15Minutes")).json())).toMatchObject({ reviews: [{ point: "first15Minutes", isFine: true }], dueReview: null });
    expect(await refusal(review("first15Minutes"))).toBe("ACTION_FORBIDDEN");
    await server.sql("update app.site_settings set holidays = '{}'");
    await pass("5 days");
    expect((await list())[0]!.dueReview).toBe("firstHour");
    await review("firstHour");
    expect((await list())[0]!.dueReview).toBe("nextWorkingDay");
    await pass("0 days");
  });

  it("has its last look on the next day on which people work", async () => {
    await server.sql("update app.site_settings set holidays = '{2027-03-29}'");
    // A Friday evening in Hong Kong, before a holiday on Monday.
    const [row] = await server.sql<{ due: Date }>("select app.look_due('2027-03-26T12:00:00Z', 'nextWorkingDay') as due");
    expect(row!.due.toISOString()).toBe("2027-03-29T16:00:00.000Z");
    await server.sql("update app.site_settings set holidays = '{}'");
  });

  it("goes back once, and then nothing more is tried", async () => {
    await write("made-up-2", "b".repeat(40));
    expect((await list()).map(({ state }) => state)).toEqual(["live", "replaced"]);
    const both = await Promise.all([goBack("made-up-2"), goBack("made-up-2")]);
    expect(both.sort()).toEqual(["goBack", "taken"]);
    expect((await list()).map(({ state, wasAutomatic }) => [state, wasAutomatic])).toEqual([["rolledBack", true], ["live", false]]);
    expect(await goBack("made-up-1")).toBe("nothingBefore");
    // Another bad one after it can go back to the same good version.
    await write("made-up-3", "c".repeat(40));
    expect(await goBack("made-up-3")).toBe("goBack");
    // One that came back and fails as well stays, though there is another before it.
    await write("made-up-4", "d".repeat(40));
    await write("made-up-4b", "d".repeat(40));
    expect(await goBack("made-up-4b")).toBe("goBack");
    expect(await goBack("made-up-4")).toBe("taken");
  });

  it("stays when the version before cannot work with its database", async () => {
    await server.sql("insert into migrations.applied (name, checksum, applied_at) values ('20991231000000_made_up.sql', 'x', clock_timestamp())");
    const id = await write("made-up-5", "e".repeat(40));
    expect((await record(id)).migrations).toEqual(["20991231000000_made_up"]);
    expect(await goBack("made-up-5")).toBe("incompatible");
    expect((await list())[0]!.state).toBe("live");
    await server.sql("insert into migrations.applied (name, checksum, applied_at) values ('20991231000001_made_up.sql', 'x', clock_timestamp())");
    await write("made-up-6", "f".repeat(40), ["20991231000001_made_up"]);
    expect(await goBack("made-up-6")).toBe("goBack");
  });

  it("can be written down by nobody who uses the site", async () => {
    const { asPerson } = await import("../../src/server/database/access");
    const { sql } = await import("kysely");
    await expect(asPerson(admin.id, (transaction) => sql`select app.write_release(${sha}, 'x', 'x', '[]', '{}')`.execute(transaction))).rejects.toThrow("permission denied");
    await expect(asPerson(admin.id, (transaction) => sql`select * from app.claim_way_back('x', true)`.execute(transaction))).rejects.toThrow("permission denied");
  });
});
