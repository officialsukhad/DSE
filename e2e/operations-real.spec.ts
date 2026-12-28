import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import type { GameQuestion } from "../src/contracts/daily-game";
import { hongKongToday } from "../src/components/learning/time";
import { addDays } from "../src/components/planning/days";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleQuestion } from "../tests/support/learning-examples";
import { button, choose, chooseExactly, confirmHeld, field, heading } from "./support/identity-pages";
import { approveCourse, buyCourse, call, draftCourse, publishPage, type Versioned } from "./support/real-course";
import { asAdministrator, forgetAttempts, hasRealServer, inNewBrowser, newStaff, newStaffAnywhere, newStudent } from "./support/real-server";
import { test } from "./support/real-test";

// The whole of S08 to S13 against the real server and database. The AI and the payment company are made up.
const { ADMIN_DATABASE_URL, AUTH_SECRET, LOCAL_FILES_DIR, PAYMENTS_DATABASE_URL } = process.env;
test.skip(!hasRealServer || !ADMIN_DATABASE_URL || !AUTH_SECRET || !LOCAL_FILES_DIR || !PAYMENTS_DATABASE_URL, "needs the local database, its administrator, the payments login and a folder for files");
test.use({ actionTimeout: 15_000 });
test.beforeAll(forgetAttempts);

const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words }).first();
const newMark = () => randomUUID().slice(0, 8);
const people = async (browser: Browser, baseURL: string, count: number) => Promise.all(Array.from({ length: count }, () => inNewBrowser(browser, baseURL)));
/** What the server answers to a request that a page would not make for this person. */
const statusOf = (page: Page, method: string, path: string, body?: object) =>
  page.evaluate(
    async ({ method, path, body }) =>
      (await fetch(`/api/v1${path}`, { method, ...(body && { body: JSON.stringify(body) }), headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } })).status,
    { method, path, body },
  );
/** Changes what never changes by itself, in one step and only for this one record. */
async function force(change: (id: string) => string, id: string) {
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  await asAdministrator(`do $$ begin perform set_config('session_replication_role', 'replica', true); ${change(id)}; end $$`);
}
/** A course that anyone can buy, made by this tutor. */
async function openCourse(tutor: Page, admin: Page, includes?: readonly string[]) {
  const course = await draftCourse(tutor, includes);
  const { version } = await call<Versioned>(tutor, "GET", `/managed-courses/${course.id}`);
  await call(tutor, "POST", `/managed-courses/${course.id}/actions`, { action: "submit", version });
  await approveCourse(admin, course.id);
  return course;
}
const both = (label: string, language: "en" | "zh-HK") => en.publishing.inLanguage.replace("{field}", label).replace("{language}", en.publishing.language[language]);
async function fillBoth(page: Page, label: string, english: string, chinese: string) {
  await field(page, both(label, "en")).fill(english);
  await field(page, both(label, "zh-HK")).fill(chinese);
}

test("a student plans, misses a day and finds a new one, and nobody else can touch the plan", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(180_000);
  const p = en.planner;
  const [other] = (await people(browser, baseURL!, 1)) as [Page];
  await Promise.all([newStudent(student), newStudent(other)]);
  await student.goto("/en/student/planner");
  await choose(student, p.examYear, "2028");
  await choose(student, p.form, "S5");
  await chooseExactly(student, p.addSubject, "Mathematics");
  await student.getByLabel(/Topics you find hard in Mathematics/).fill("Circles");
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) await student.getByLabel(day).fill("90");
  await button(student, p.saveSettings).click();
  await expect(said(student, p.settingsSaved)).toBeVisible();
  await button(student, p.workOut).click();
  await button(student, p.accept).click();
  await expect(said(student, p.accepted)).toBeVisible();
  await expect(student.getByRole("listitem").filter({ hasText: "Circles" }).first()).toContainText(p.reasons.weakTopic);

  const title = `Read chapter ${newMark()}`;
  await button(student, p.add).click();
  await field(student, p.field.title).fill(title);
  await student.getByLabel(p.field.minutes).fill("45");
  await button(student, p.addSave).click();
  const card = student.locator("[data-drop]").getByRole("listitem").filter({ hasText: title });
  await expect(card).toBeVisible();

  const [entry] = (await asAdministrator("select id from app.revision_tasks where title = $1", title)) as { id: string }[];
  await force((id) => `update app.revision_tasks set due_on = app.today_in_hong_kong() - 1 where id = '${id}'`, entry!.id);
  await student.reload();
  await expect(student.getByText("1 thing was planned and not done.")).toBeVisible();
  await button(student, p.catchUp).click();
  await expect(student.getByText(new RegExp(title)).first()).toBeVisible();
  await button(student, p.accept).click();
  await expect(said(student, p.accepted)).toBeVisible();
  await expect(student.getByText("1 thing was planned and not done.")).toHaveCount(0);
  const [moved] = (await asAdministrator("select version, due_on >= app.today_in_hong_kong() as is_ahead from app.revision_tasks where id = $1", entry!.id)) as { version: number; is_ahead: boolean }[];
  expect(moved!.is_ahead).toBe(true);

  await student.goto("/zh-HK/student/planner");
  await expect(heading(student)).toHaveText(zh.planner.title);
  await expect(student.locator("[data-drop]").first()).toBeVisible();
  // Removing what is not theirs looks like removing what is gone already, and changes nothing.
  await statusOf(other, "DELETE", `/study-plan/entries/${entry!.id}?version=${moved!.version}`);
  expect(await asAdministrator("select from app.revision_tasks where id = $1 and due_on is not null", entry!.id)).toHaveLength(1);
  await other.goto("/en/student/planner");
  await expect(other.getByRole("main")).not.toContainText(title);
});

test("a post is answered and reported, a moderator hides it, and its author learns why", async ({ page: author, browser, baseURL }) => {
  test.setTimeout(240_000);
  const c = en.community;
  const m = en.moderation;
  const [reader, support, admin] = (await people(browser, baseURL!, 3)) as [Page, Page, Page];
  await Promise.all([
    newStudent(author),
    newStudent(reader),
    newStaff(support, "support", "/en/support-desk/moderation", m.title),
    newStaff(admin, "admin", "/en/admin/staff", en.staff.title),
  ]);
  await publishPage(admin, "community", { en: "Made-up guidelines", "zh-HK": "虛構社群守則" });
  const mark = newMark();
  const title = `How do you revise ${mark}?`;
  const join = async (page: Page, name: string) => {
    await field(page, c.name).fill(name);
    await page.getByText(c.accept).click();
    await button(page, c.join).click();
  };

  await author.goto("/en/student/community");
  await button(author, c.newThread).click();
  await join(author, `Panda ${mark}`);
  await field(author, c.threadTitle).fill(title);
  await author.getByRole("textbox", { name: c.text, exact: true }).fill("I forget things by Friday.");
  await button(author, c.post).click();
  await expect(heading(author)).toHaveText(title);
  const address = new URL(author.url()).pathname;

  await reader.goto(address);
  await join(reader, `Tiger ${mark}`);
  await reader.getByRole("textbox", { name: c.yourReply }).fill("Try again on Sunday.");
  await button(reader, c.sendReply).click();
  await expect(said(reader, c.replySent)).toBeVisible();
  await reader.getByRole("button", { name: `More for the post by Panda ${mark}` }).click();
  await reader.getByRole("menuitem", { name: c.report }).click();
  await choose(reader, c.reason, c.reasons.spam);
  await button(reader, c.report).click();
  await expect(said(reader, c.reported)).toBeVisible();
  // A student is no moderator, whatever address is typed.
  expect(await statusOf(reader, "GET", "/moderation-cases")).toBe(403);
  await author.reload();
  await expect(author.getByText("Try again on Sunday.")).toBeVisible();

  await support.goto("/en/support-desk/moderation");
  await support.getByRole("list", { name: m.cases }).getByRole("link", { name: new RegExp(mark) }).click();
  await expect(support.getByRole("region", { name: m.post })).toContainText(`Panda ${mark} wrote`);
  await expect(support.getByRole("main")).not.toContainText("@example.invalid");
  await choose(support, m.whatToDo, m.actions.hide);
  await field(support, m.note).fill("Made up for a test.");
  await button(support, m.actions.hide).click();
  await expect(said(support, m.done.hide)).toBeVisible();

  await reader.goto(address);
  await expect(reader.getByRole("main")).not.toContainText("I forget things by Friday.");
  await author.goto("/zh-HK/student/community-decisions");
  await expect(author.getByText(zh.community.decision.hide)).toBeVisible();
  await expect(author.getByRole("main")).not.toContainText("Made up for a test.");
});

test("questions are offered and approved, a student plays until midnight, and gets the saved answers marked", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(300_000);
  const g = en.game;
  const s = en.staffGame;
  const [tutor, editor, admin, other] = (await people(browser, baseURL!, 4)) as [Page, Page, Page, Page];
  await Promise.all([
    newStudent(student),
    newStudent(other),
    newStaff(tutor, "tutor", "/en/tutor/daily-game", s.title),
    newStaff(editor, "content", "/en/content/daily-game", s.title),
    newStaff(admin, "admin", "/en/admin/staff", en.staff.title),
  ]);
  const course = await openCourse(tutor, admin, ["videoLessons", "dailyGame"]);
  // Without digits, because a hint may not hold the answer, which is a number here.
  const mark = newMark().replace(/\d/g, "x");
  const kinds = exampleQuestion.content.parts.filter(({ kind }) => kind !== "written").slice(0, 2);
  for (let number = 0; number < 5; number += 1) {
    const content = { ...exampleQuestion.content, topic: number % 2 ? "Geometry" : "Algebra", parts: [{ ...kinds[number % kinds.length]!, id: randomUUID() }] };
    const made = await call<Versioned>(tutor, "POST", "/bank-questions", { content });
    await call(tutor, "POST", `/bank-questions/${made.id}/actions`, { action: "finish", version: made.version });
  }

  await tutor.goto("/en/tutor/daily-game");
  await tutor.getByRole("tab", { name: s.offerTab }).click();
  const mine = tutor.getByRole("list", { name: s.offerTab }).getByRole("checkbox");
  await expect(mine).toHaveCount(5);
  for (const box of await mine.all()) await box.check({ force: true });
  await button(tutor, s.offer).click();
  await button(tutor, s.offer).click();
  await expect(said(tutor, "5 questions are offered.")).toBeVisible();
  // Nobody approves their own.
  const offered = (await call<{ items: GameQuestion[] }>(tutor, "GET", "/game-questions?limit=100&state=waiting")).items;
  expect(offered).toHaveLength(5);
  expect(await statusOf(tutor, "POST", "/game-questions/decisions", { action: "approve", items: offered.map(({ id, version }) => ({ id, version })), note: null })).toBe(403);

  for (const { id, version } of offered) await call(editor, "PUT", `/game-questions/${id}/hint`, { version, hint: { en: `Draw it first ${mark}.`, "zh-HK": `先畫圖${mark}。` } });
  await editor.reload();
  const first = editor.getByRole("list", { name: s.questions }).getByRole("listitem").first();
  await first.getByText(s.readQuestion).click();
  await expect(first).toContainText(en.paper.rightAnswer);
  await editor.getByText(/^Choose all \d+ questions here$/).click();
  await button(editor, s.decisions.approve).click();
  await button(editor, s.decisions.approve).click();
  await expect(said(editor, /questions are approved/)).toBeVisible();

  await buyCourse(student, baseURL!, course.slug);
  await student.goto("/en/student/daily-game");
  await button(student, `${g.start}: Mathematics`).click();
  await expect(student.getByRole("heading", { name: /^Question 1 of/ })).toBeVisible();
  const id = new URL(student.url()).pathname.split("/").at(-1)!;
  await button(student, g.hint).click();
  await expect(student.getByText(/Draw it first/)).toBeVisible();
  const answer = async () => {
    const choices = student.getByRole("main").getByRole("radio");
    if (await choices.count()) await choices.first().check();
    else await student.getByRole("main").getByRole("textbox").first().fill("12");
    await expect(student.getByText(en.exam.saved)).toBeVisible();
  };
  await answer();
  await expect(student.getByRole("main")).not.toContainText(en.paper.rightAnswer);
  await student.getByRole("link", { name: "繁體中文" }).click();
  await expect(student.getByRole("heading", { name: /^第 1 題/ })).toBeVisible();
  await expect(student.getByText(/先畫圖/)).toBeVisible();
  await student.getByRole("link", { name: "English" }).click();

  await other.goto(`/en/student/daily-game/${id}`);
  await expect(other.getByText(g.gone)).toBeVisible();

  // Midnight.
  await force((attempt) => `update app.attempts set started_at = started_at - interval '1 day', ends_at = clock_timestamp() - interval '1 second', game_day = game_day - 1 where id = '${attempt}'`, id);
  await student.goto(`/en/student/daily-game/${id}`);
  await student.getByRole("link", { name: g.seeResult }).or(heading(student).filter({ hasText: g.result })).first().waitFor();
  if (await student.getByRole("link", { name: g.seeResult }).count()) await student.getByRole("link", { name: g.seeResult }).click();
  await expect(heading(student)).toHaveText(g.result);
  await expect(student.getByText(g.endedByMidnight, { exact: false })).toBeVisible();
  await expect(student.getByText("You used 1 hint.", { exact: false })).toBeVisible();
  await expect(student.getByText(en.paper.rightAnswer).first()).toBeVisible();
  // The new day has its own game.
  await student.goto("/en/student/daily-game");
  await expect(button(student, `${g.start}: Mathematics`)).toBeVisible();
  await expect(student.getByRole("list", { name: g.earlier }).getByRole("link")).toHaveCount(1);
});

test("the AI answers from the student's lessons, and when it is off or fails, a person helps", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(300_000);
  const t = en.aiTutor;
  const a = en.aiSettings;
  const h = en.helpChat;
  const [tutor, admin, support, other] = (await people(browser, baseURL!, 4)) as [Page, Page, Page, Page];
  await Promise.all([
    newStudent(student),
    newStudent(other),
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(support, "support", "/en/support-desk/tickets", en.staffTickets.title),
    newStaff(admin, "admin", "/en/admin/system-settings", en.nav.systemSettings),
  ]);
  const setAi = async (tutorOn: boolean) => {
    const { version } = await call<{ version: number }>(admin, "GET", "/managed-ai");
    await call(admin, "PUT", "/managed-ai", { version, tutorOn, draftsOn: false, messagesPerDay: 30, draftsPerDay: 10, monthlyLimitCents: 100_000, keepDays: 90 });
  };
  await setAi(false);
  const course = await openCourse(tutor, admin);
  await buyCourse(student, baseURL!, course.slug);
  const link = student.getByRole("link", { name: en.nav.aiTutor, exact: true });

  await test.step("off", async () => {
    await student.goto("/en/student/ai-tutor");
    await expect(student.getByText(t.off)).toBeVisible();
    await expect(link).toHaveCount(0);
  });

  await test.step("a Super admin turns it on", async () => {
    await admin.goto("/en/admin/system-settings");
    await admin.getByRole("tab", { name: a.tab, exact: true }).click();
    await button(admin, a.change).click();
    await admin.getByText(a.tutorOn).click();
    await confirmHeld(admin, a.change);
    await expect(admin.getByText(a.tutorIsOn)).toBeVisible();
    expect(await statusOf(support, "GET", "/managed-ai")).toBe(403);
  });

  const ask = async (page: Page, words: string) => {
    await field(page, t.question).fill(words);
    await button(page, t.send).click();
  };
  await test.step("an answer with its source, and one without", async () => {
    await student.goto("/en/student/ai-tutor");
    await expect(link).toBeVisible();
    await expect(student.getByText(en.ai.isAi)).toBeVisible();
    await expect(student.getByText(en.ai.simulated)).toBeVisible();
    await choose(student, t.subject, "Mathematics");
    await ask(student, "How does factorising work?");
    await expect(student.getByText(/\(Made up \/ 虛構\) How does factorising work\?/).first()).toBeVisible();
    await expect(student.getByRole("list", { name: /^Questions and answers/ }).getByRole("link", { name: /Factorising/ }).first()).toHaveAttribute("href", new RegExp(course.id));
    await student.goto("/zh-HK/student/ai-tutor");
    await expect(student.getByText(zh.ai.isAi)).toBeVisible();
    await expect(student.getByText(zh.ai.simulated)).toBeVisible();
  });

  await test.step("someone without the course", async () => {
    const conversation = new URL((await student.getByRole("list", { name: zh.aiTutor.earlier }).getByRole("link").first().getAttribute("href"))!, baseURL!).searchParams.get("conversation")!;
    expect(await statusOf(other, "GET", `/ai-conversations/${conversation}?locale=en`)).toBe(404);
  });

  await test.step("it fails, and nothing typed is lost", async () => {
    const port = 3103;
    const origin = `http://localhost:${port}`;
    const failing = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
      env: { ...process.env, APP_ENV: "test", APP_ORIGIN: origin, AI_ALLOWED: "true", AI_PROVIDER: "simulated", SIMULATED_AI: "fails" },
      stdio: "ignore",
    });
    try {
      await expect.poll(() => fetch(origin).then(({ ok }) => ok, () => false), { timeout: 45_000 }).toBe(true);
      await student.goto(`${origin}/en/student/ai-tutor`);
      await choose(student, t.subject, "Mathematics");
      await ask(student, "What is a factorising error?");
      await expect(student.getByText(t.notCounted, { exact: false })).toBeVisible();
      await expect(field(student, t.question)).toHaveValue("What is a factorising error?");
      await expect(student.getByText(/^\(Made up/)).toHaveCount(0);
    } finally {
      failing.kill();
    }
  });

  await test.step("a person helps", async () => {
    await setAi(false);
    const subject = `Factorising ${newMark()}`;
    await student.goto("/en/student");
    await expect(link).toHaveCount(0);
    await student.getByRole("banner").getByRole("button", { name: h.open, exact: true }).click();
    await button(student, h.topics.moreHelp).click();
    await field(student, h.subject).fill(subject);
    await field(student, h.message).fill("The AI did not answer me.");
    await button(student, h.send).click();
    await expect(student.getByRole("dialog").getByText(/^Sent\./)).toBeVisible();
    await student.getByRole("dialog").getByRole("link", { name: h.openTicket }).click();
    await expect(student).toHaveURL(/\/en\/student\/tickets\/[0-9a-f-]{36}$/);
    const id = new URL(student.url()).pathname.split("/").at(-1)!;
    expect(await statusOf(other, "GET", `/tickets/${id}`)).toBe(404);

    await support.goto(`/en/support-desk/tickets/${id}`);
    await button(support, en.staffTickets.take).click();
    await expect(said(support, en.staffTickets.done.take)).toBeVisible();
    await field(support, en.staffTickets.replyTo).fill("Here is a person.");
    await button(support, en.staffTickets.sendReply).click();
    await expect(said(support, en.staffTickets.sentReply)).toBeVisible();
    await student.reload();
    await expect(student.getByText("Here is a person.")).toBeVisible();
    await student.goto(`/zh-HK/student/tickets/${id}`);
    await expect(heading(student)).toHaveText(subject);
    await button(support, en.staffTickets.close).click();
    await expect(said(support, en.staffTickets.done.close)).toBeVisible();
    await student.reload();
    await expect(student.getByText(zh.tickets.closedNote)).toBeVisible();
    await field(student, zh.tickets.reply).fill("還有一個問題。");
    await button(student, zh.tickets.send).click();
    await expect(student.getByText("還有一個問題。").first()).toBeVisible();
    await expect(student.getByText(zh.tickets.closedNote)).toHaveCount(0);
  });
});

test("Marketing shows a banner to visitors, sees it pressed, and ends it", async ({ page: visitor, browser, baseURL }) => {
  test.setTimeout(180_000);
  const c = en.campaigns;
  const [marketing, tutor] = (await people(browser, baseURL!, 2)) as [Page, Page];
  await Promise.all([newStaff(marketing, "marketing", "/en/marketing/campaigns", c.title), newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle)]);
  // One place shows one banner, so what a stopped run left behind ends first.
  const { items } = await call<{ items: (Versioned & { name: string })[] }>(marketing, "GET", "/campaigns?limit=100&state=running");
  for (const { id, name, version } of items) if (name.startsWith("Offer ")) await call(marketing, "POST", `/campaigns/${id}/actions`, { action: "end", version });
  const mark = newMark();
  await button(marketing, c.new).click();
  await field(marketing, c.name).fill(`Offer ${mark}`);
  await button(marketing, c.new).click();
  await expect(heading(marketing)).toHaveText(`Offer ${mark}`);
  await button(marketing, c.newBanner).click();
  await fillBoth(marketing, c.bannerTitle, `Learn algebra ${mark}`, `學習代數${mark}`);
  await marketing.getByLabel(c.priority, { exact: true }).fill("100");
  await choose(marketing, c.leadsTo, c.targets.catalogue);
  await fillBoth(marketing, c.button, "See every course", "查看所有課程");
  await button(marketing, c.saveBanner).click();
  await expect(said(marketing, c.bannerSaved)).toBeVisible();
  await marketing.getByLabel(c.startsAt).fill(`${addDays(hongKongToday(), -1)}T09:00`);
  await button(marketing, c.save).click();
  await expect(said(marketing, c.saved)).toBeVisible();
  await button(marketing, c.actions.schedule).click();
  await confirmHeld(marketing, c.actions.schedule);
  await expect(said(marketing, c.actionDone.schedule)).toBeVisible();
  const id = new URL(marketing.url()).pathname.split("/").at(-1)!;
  expect(await statusOf(tutor, "GET", `/campaigns/${id}`)).toBe(403);
  await tutor.goto(`/en/marketing/campaigns/${id}`);
  await expect(heading(tutor)).toHaveText(en.error.forbidden.title);

  const banner = visitor.getByRole("complementary").filter({ hasText: mark });
  await visitor.goto("/zh-HK");
  await expect(banner).toContainText(`學習代數${mark}`);
  await banner.scrollIntoViewIfNeeded();
  await visitor.goto("/en");
  await expect(banner).toContainText(`Learn algebra ${mark}`);
  await banner.scrollIntoViewIfNeeded();
  await banner.getByRole("link", { name: "See every course" }).click();
  await expect(visitor).toHaveURL(/\/en\/courses/);
  await expect(async () => {
    await marketing.reload();
    await expect(marketing.getByText("Pressed 1 time", { exact: false }).first()).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });

  await button(marketing, c.actions.end).click();
  await confirmHeld(marketing, c.actions.end);
  await expect(said(marketing, c.actionDone.end)).toBeVisible();
  await visitor.goto("/en");
  await expect(heading(visitor)).toBeVisible();
  await expect.poll(async () => (await visitor.reload(), await visitor.waitForLoadState("networkidle"), banner.count()), { timeout: 60_000 }).toBe(0);
});

test("Finance settles a payment, and a Super admin gives its student more time", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(300_000);
  const s = en.settlements;
  const a = en.access;
  const l = en.learners;
  const [tutor, finance, admin, support] = (await people(browser, baseURL!, 4)) as [Page, Page, Page, Page];
  const [person] = await Promise.all([
    newStudent(student),
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(finance, "finance", "/en/finance/settlement", s.title),
    newStaff(admin, "admin", "/en/admin/students", l.title),
    newStaff(support, "support", "/en/support-desk/students", l.title),
  ]);
  const course = await openCourse(tutor, admin);
  const { paymentId } = await buyCourse(student, baseURL!, course.slug);

  await test.step("the statement", async () => {
    const reference = `TEST-${newMark()}`;
    const rows = ["payment_id,kind,amount_cents,fee_cents,currency,paid_on", `${paymentId},payment,63000,2100,HKD,${hongKongToday()}`];
    await finance.locator('input[type="file"]').setInputFiles({ name: "made-up.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\n")) });
    await field(finance, s.reference).fill(reference);
    await field(finance, s.payoutTyped).fill("609");
    await button(finance, s.compare).click();
    await expect(said(finance, `${reference} is added.`)).toBeVisible();
    await finance.getByRole("link", { name: reference }).click();
    await expect(heading(finance)).toHaveText(reference);
    await expect(button(finance, s.accept).or(finance.getByText(s.explainFirst)).first()).toBeVisible();
    // Other tests pay on the same day, and this statement does not have those payments.
    const explain = finance.getByRole("button", { name: new RegExp(`^${s.explain}: `) });
    const explained = finance.getByRole("button", { name: new RegExp(`^${s.changeExplanation}: `) });
    // After many tests on one database there is more than one page of them.
    const more = button(finance, en.buying.more);
    while ((await more.count()) > 0) {
      const shown = await explain.count();
      await more.click();
      await expect.poll(() => explain.count()).toBeGreaterThan(shown);
    }
    const total = await explain.count();
    for (let done = 1; done <= total; done += 1) {
      await explain.first().click();
      await field(finance, s.explanation).fill("A payment of another test.");
      await button(finance, s.explain).click();
      // The button is also gone while its form is open, so this waits for the saved explanation.
      await expect(explained).toHaveCount(done);
    }
    await button(finance, s.accept).click();
    await field(finance, s.note).fill("Payments of other tests are missing.");
    await confirmHeld(finance, s.accept);
    await expect(said(finance, s.accepted)).toBeVisible();
    expect(await statusOf(admin, "POST", "/settlements", {})).not.toBe(200);
    expect(await statusOf(support, "GET", "/settlements")).toBe(403);
  });

  await test.step("more time", async () => {
    await expect(support.getByText(l.noneSupport)).toBeVisible();
    await admin.goto("/en/admin/students");
    await admin.getByRole("searchbox", { name: en.staffOrders.search }).fill(person.email);
    const found = admin.getByRole("list", { name: l.list }).getByRole("listitem");
    await expect(found).toHaveCount(1);
    await found.getByRole("link").click();
    await choose(admin, a.what, a.kinds.extend);
    await choose(admin, a.course, course.title.en);
    await admin.getByLabel(a.lastDay).fill("2030-02-05");
    await button(admin, a.look).click();
    await expect(admin.getByRole("region", { name: a.preview })).toContainText("until the end of 5 February 2030");
    await button(admin, "Change 1 student").click();
    await field(admin, a.reason).fill("Made up for a test.");
    await confirmHeld(admin, "Change 1 student");
    await expect(said(admin, "Done. 1 student is changed.")).toBeVisible();
    const learner = new URL(admin.url()).pathname.split("/").at(-1)!;
    expect(await statusOf(support, "GET", `/learners/${learner}?locale=en`)).toBe(404);
    await student.goto(`/en/student/my-courses/${course.id}`);
    await expect(student.getByRole("main")).toContainText(/5 Feb(ruary)? 2030/);
    await student.goto(`/zh-HK/student/my-courses/${course.id}`);
    await expect(student.getByRole("main")).toContainText("2030年2月5日");
  });
});

/** Opens every page that the menu of a workspace has, and collects what went wrong. */
async function openEverything(page: Page, workspace: string) {
  const wrong: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/v1/") && response.status() >= 400) wrong.push(`${new URL(page.url()).pathname}: ${response.status()} ${new URL(response.url()).pathname}`);
  });
  for (const locale of ["en", "zh-HK"] as const) {
    await page.goto(`/${locale}/${workspace}`);
    await expect(heading(page)).toBeVisible();
    const links = page.getByRole("main").getByRole("navigation").locator(`a[href^="/${locale}/"]`);
    const addresses = [...new Set(await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!)))];
    expect(addresses.length).toBeGreaterThan(4);
    for (const address of addresses) {
      await page.goto(address);
      await expect(heading(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      const words = (await page.getByRole("main").getByRole("alert").filter({ hasText: /./ }).allTextContents()).join(" ");
      if (words) wrong.push(`${address}: ${words}`);
      const width = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (width > 0) wrong.push(`${address}: ${width} pixels too wide`);
    }
  }
  return wrong;
}

for (const workspace of ["student", "tutor", "admin", "finance", "marketing", "support-desk", "content"] as const) {
  test(`every page in the menu of ${workspace} opens with the real server, in both languages`, async ({ page }) => {
    test.setTimeout(300_000);
    if (workspace === "student") await newStudent(page);
    else await newStaffAnywhere(page, workspace);
    expect(await openEverything(page, workspace)).toEqual([]);
  });
}
