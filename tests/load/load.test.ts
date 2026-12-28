import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { attemptSchema, savedAnswerSchema } from "../../src/contracts/assessment";
import { cartSchema, paymentPageSchema } from "../../src/contracts/commerce";
import { playbackSchema, progressResponseSchema } from "../../src/contracts/learning";
import { loadModel, measures } from "../../src/contracts/monitoring";
import { withClient } from "../../scripts/db/bootstrap";
import { loginsOf, startSite, type Site } from "../built/site";
import { origin, registerFully, startServer, type Browser, type TestServer } from "../integration/browser";
import { addQuestion, addTest, addVideo, giveCourse, lessonsOf, publishWith, startCourse } from "../integration/learning-records";
import { publicCourse, publishRefundTerms } from "../integration/order-records";
import { idOf, staffMember } from "../integration/staff-people";
import { messageAbout, sendPaymentMessage } from "../support/simulated-payments";

/**
 * The agreed load against two servers and one database on this computer, with one server killed in the middle.
 * It says something about our code, and nothing about the hosting.
 */
const minutes = Number(process.env.LOAD_MINUTES ?? loadModel.minutes);
const ports = [3121, 3122] as const;
const secret = "made-up-secret-for-tests-made-up-secret";
const query = "?locale=en";
const saveEveryMs = 60_000 / loadModel.answersPerLearnerPerMinute;

let server: TestServer;
let settings: Record<string, string>;
const sites: (Site | undefined)[] = [];
let slug: string;
let courseId: string;
let lessonId: string;
let testId: string;
let forSale: string;
const learners: { browser: Browser; id: string }[] = [];

const times = { reads: [] as number[], saves: [] as number[], others: [] as number[] };
const faults: string[] = [];
let retried = 0;
let requests = 0;
let mostConnections = 0;

beforeAll(async () => {
  server = await startServer();
  await publishRefundTerms(server);
  const [tutor, admin] = [await staffMember(server, "load-tutor@example.invalid", "tutor"), await staffMember(server, "load-admin@example.invalid", "admin")];
  slug = "load-course";
  const course = await startCourse(tutor, slug);
  const [test, video] = [await addTest(tutor, course.id, [await addQuestion(tutor)]), await addVideo(tutor, course.id)];
  const published = await publishWith(tutor, admin, course, [{ kind: "test", id: test.id, number: 1 }, { kind: "video", id: video.id }]);
  [courseId, lessonId, testId, forSale] = [course.id, lessonsOf(published)[0]!.id, test.id, await publicCourse(server)];
  for (let number = 0; number < loadModel.learners; number += 1) {
    const email = `load-${number}@example.invalid`;
    // Everyone from one network, as a class at school is. Its limit of emails is not what is tried here.
    await server.sql("delete from identity.attempts");
    const browser = await registerFully(server, email);
    const id = await idOf(server, email);
    await giveCourse(server, id, courseId);
    learners.push({ browser, id });
  }
  settings = { ...loginsOf(server.database), APP_ORIGIN: origin, SIMULATED_MESSAGES_DIR: server.messages, LOCAL_FILES_DIR: server.files };
  sites.push(...(await Promise.all(ports.map((port) => startSite(port, settings)))));
});
afterAll(async () => {
  for (const site of sites) await site?.stop();
  await server?.stop();
});

type Kind = keyof typeof times;
/** To either server, and to the other one when the first does not answer, as a load balancer does. */
async function ask(browser: Browser, kind: Kind, method: string, path: string, body?: object): Promise<{ status: number; body: unknown }> {
  const key = randomUUID();
  for (let tries = 0; ; tries += 1) {
    const port = ports[(requests += 1) % 2]!;
    const started = performance.now();
    try {
      const response = await fetch(`http://localhost:${port}/api/v1${path}`, {
        method,
        body: body && JSON.stringify(body),
        headers: { Cookie: [...browser.cookies].map(([name, value]) => `${name}=${value}`).join("; "), ...(method !== "GET" && { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key }) },
      });
      const reply = { status: response.status, body: response.status === 204 ? null : ((await response.json()) as unknown) };
      times[kind].push(performance.now() - started);
      if (response.status >= 500) faults.push(`${method} ${path.replace(/[0-9a-f-]{36}/g, "[id]")} ${response.status}`);
      return reply;
    } catch (error) {
      // The connection was refused or cut, so this one was never answered.
      if (tries === 20) throw error;
      retried += 1;
      await wait(200);
    }
  }
}

async function learn(learner: (typeof learners)[number], index: number, endsAt: number) {
  const { browser } = learner;
  await wait((index / loadModel.learners) * saveEveryMs);
  const attempt = attemptSchema.parse((await ask(browser, "others", "POST", `/attempts${query}`, { from: "test", testId, extraPercent: 0 })).body);
  const part = attempt.questions[0]!.parts.find((each) => each.part.kind === "written")!.part.id;
  const { playbackId } = playbackSchema.parse((await ask(browser, "others", "POST", `/my-courses/${courseId}/lessons/${lessonId}/playback`, { replaces: null })).body);
  let revision = 0;
  let sequence = 0;
  let watched = 0;
  let next = Date.now();
  const reads = [`/courses${query}`, `/courses/${slug}${query}`, `/search${query}&q=algebra${index % 7}`, `/tutors${query}`];
  for (let turn = 0; Date.now() < endsAt; turn += 1) {
    const text = `Answer ${turn} of learner ${index}`;
    const sent = { revision, answer: { kind: "written", text, fileIds: [] }, isFlagged: false, seconds: 5 };
    const { status, body } = await ask(browser, "saves", "PUT", `/attempts/${attempt.id}/answers/${part}`, sent);
    if (status === 200) revision = savedAnswerSchema.parse(body).revision;
    else {
      // It was saved, and the server was killed before it could say so.
      const now = attemptSchema.parse((await ask(browser, "others", "GET", `/attempts/${attempt.id}${query}`)).body).questions[0]!.parts.find((each) => each.part.id === part)!;
      expect(now).toMatchObject({ revision: revision + 1, answer: { text } });
      revision = now.revision;
    }
    const from = watched;
    watched = Math.min(590, watched + 10);
    const { status: reported, body: progress } = await ask(browser, "saves", "PUT", `/playbacks/${playbackId}/progress`, { sequence: (sequence += 1), positionSeconds: watched, watched: from < watched ? [[from, watched]] : [] });
    expect(reported).toBe(200);
    progressResponseSchema.parse(progress);
    await ask(browser, "reads", "GET", reads[(turn + index) % reads.length]!);
    if (turn % 4 === 1) await ask(browser, "others", "GET", `/my-courses/${courseId}${query}`);
    if (turn === 1 && index % 5 === 0) await buy(learner);
    next += saveEveryMs;
    await wait(Math.max(0, next - Date.now()));
  }
  return { attemptId: attempt.id, part, revision };
}

async function buy({ browser }: (typeof learners)[number]) {
  const cart = cartSchema.parse((await ask(browser, "others", "PUT", `/cart/items/${forSale}${query}`, { list: "items", batches: [] })).body);
  const { url } = paymentPageSchema.parse((await ask(browser, "others", "POST", "/checkout", { quote: cart.quote, locale: "en" })).body);
  const message = messageAbout(url, "paid");
  // The company sends the same message to both servers at once, and again until it is answered.
  await Promise.all(ports.map(async (port) => {
    for (let tries = 0; ; tries += 1) {
      const isDone = await sendPaymentMessage(`http://localhost:${port}`, secret, message).then(({ ok }) => ok, () => false);
      if (isDone) return;
      if (tries === 60) throw new Error("The payment message was never taken");
      await wait(500);
    }
  }));
}

/** 95 of 100 were faster. */
const ninetyFive = (list: number[]) => Math.round(list.toSorted((one, other) => one - other)[Math.ceil(list.length * 0.95) - 1]!);

it(`holds ${loadModel.learners} students for ${minutes} minutes, also when a server is killed`, async () => {
  const endsAt = Date.now() + minutes * 60_000;
  let isOver = false;
  const inside = new URL(server.database.admin);
  const watching = withClient(inside, async (client) => {
    while (!isOver) {
      const { rows } = await client.query<{ count: number }>("select count(*)::integer as count from pg_stat_activity where datname = $1", [server.database.runtime.pathname.slice(1)]);
      mostConnections = Math.max(mostConnections, rows[0]!.count);
      await wait(250);
    }
  });
  const killing = (async () => {
    await wait((minutes * 60_000) / 2);
    await sites[0]!.stop();
    sites[0] = undefined;
    await wait(5000);
    sites[0] = await startSite(ports[0], settings);
  })();
  const done = await Promise.all(learners.map((learner, index) => learn(learner, index, endsAt)));
  await killing;
  isOver = true;
  await watching;

  const figures = { minutes, requests, retried, faults: faults.length, reads95: ninetyFive(times.reads), saves95: ninetyFive(times.saves), others95: ninetyFive(times.others), slowestSave: Math.round(Math.max(...times.saves)), answersSaved: done.reduce((sum, { revision }) => sum + revision, 0), mostConnections };
  process.stdout.write(`LOAD ${JSON.stringify(figures)}\n`);
  expect(faults).toEqual([]);

  // Every answer that was taken is there, once.
  const saved = await server.sql<{ attempt_id: string; part_id: string; revision: number }>("select attempt_id, part_id, revision from app.attempt_answers where revision > 0");
  expect(saved.map(({ attempt_id: attemptId, part_id: part, revision }) => ({ attemptId, part, revision })).toSorted((one, other) => one.attemptId.localeCompare(other.attemptId)))
    .toEqual(done.toSorted((one, other) => one.attemptId.localeCompare(other.attemptId)));
  expect(done.reduce((sum, { revision }) => sum + revision, 0)).toBeGreaterThanOrEqual(loadModel.learners * loadModel.answersPerLearnerPerMinute * minutes * 0.95);

  // Ten bought something, and both servers heard of each payment.
  const buyers = Math.ceil(loadModel.learners / 5);
  const [money] = await server.sql("select count(*)::integer as orders, count(*) filter (where state = 'paid')::integer as paid from app.orders where id in (select order_id from app.order_lines where course_id = $1)", [forSale]);
  expect(money).toEqual({ orders: buyers, paid: buyers });
  const [once] = await server.sql("select (select count(*)::integer from app.course_access where course_id = $1) as accesses, (select count(*)::integer from app.ledger_entries where kind = 'payment' and order_id in (select order_id from app.order_lines where course_id = $1)) as entries", [forSale]);
  expect(once).toEqual({ accesses: buyers, entries: buyers });

  expect(figures.reads95).toBeLessThan(measures.readTime.limit);
  expect(figures.saves95).toBeLessThan(measures.saveTime.limit);
});
