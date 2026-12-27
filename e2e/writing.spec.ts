import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { learningIds } from "../tests/support/learning-examples";
import { button, choose, heading } from "./support/identity-pages";
import type { LearningServer } from "./support/learning-server";
import { expectAccessible, expectAsksBeforeClosing, expectFits, test } from "./support/site-test";
import { lateTaskId } from "./support/tasks-server";

const w = en.work;
const m = en.myTasks;
const k = en.tasks;
const essay = learningIds.essay;
const essayPage = `/en/student/writing/${essay}`;
const saves = (site: LearningServer, id = essay) => site.requestsTo(`PUT /tasks/${id}/draft`);
const submits = (site: LearningServer, id = essay) => site.requestsTo(`POST /tasks/${id}/submit`);
const taskOf = (site: LearningServer, id = essay) => site.studentTasks.find((task) => task.id === id)!;
const texts = (site: LearningServer) => taskOf(site).draft.paragraphs.map(({ text }) => text);
const state = (page: Page, words: string) => expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const saved = (page: Page) => expect(page.getByRole("status").getByText(w.saved, { exact: true }).or(page.locator("p[role=status]", { hasText: /^Saved$/ })).first()).toBeVisible();
const text = (page: Page) => page.locator("[name=text]");
const ownCourse = (page: Page, site: LearningServer) =>
  site.addCourse(algebraDraft, { ownerId: site.identity.readyViewer(page.context())!.id, ownerName: "Tai Man Chan" });
const handIn = async (page: Page) => {
  await button(page, w.handIn).click();
  await button(page, w.handInYes).click();
};

test("an essay from the plan to a second version, with the marking scheme only afterwards", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/writing");
  await expect(page.getByText(m.state.notStarted)).toBeVisible();
  await expect(page.getByText("Example assignment")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("link", { name: taskOf(site).title }).click();
  await expect(heading(page)).toHaveText(taskOf(site).title);
  await expect(page.getByText("Write about a made-up trip.")).toBeVisible();
  await expect(page.getByText(w.cannot.empty)).toBeVisible();
  await expect(button(page, w.handIn)).toHaveCount(0);
  await expect(page.getByText("Look for three ideas.")).toHaveCount(0);

  await page.locator("[name=plan]").fill("Island, storm");
  await text(page).fill("I went to an island.\n\nThen a storm came.");
  await expect(page.getByText("9 words")).toBeVisible();
  await saved(page);
  expect(taskOf(site).draft.plan).toBe("Island, storm");
  expect(texts(site)).toEqual(["I went to an island.", "Then a storm came."]);
  await expectAccessible(page);

  await handIn(page);
  await expect(page.getByText("Version 1 is handed in.")).toBeFocused();
  await expect(page.getByText("Look for three ideas.")).toBeVisible();
  await page.getByText(w.example, { exact: true }).click();
  await expect(page.getByText("A made-up example answer.")).toBeVisible();
  await expect(page.getByText(w.cannot.same)).toBeVisible();

  await choose(page, taskOf(site).criteria[0]!.name, "7.5 of 10 marks");
  await page.getByRole("textbox", { name: w.checkNote }).fill("Say what I saw.");
  await button(page, w.saveCheck).click();
  await expect(page.getByText(w.checkSaved)).toBeVisible();
  await expect(page.getByText("You gave yourself 7.5 of 10 marks.")).toBeVisible();
  expect(taskOf(site).versions[0]!.selfCheck).toEqual({ marks: [{ criterionId: learningIds.criterion, marks: 7.5 }], note: "Say what I saw." });

  await text(page).fill("I went to an island.\n\nThen a loud storm came.\n\nI went home.");
  const compared = page.getByRole("region", { name: w.compare });
  await expect(compared.getByText(w.change.changed, { exact: true })).toBeVisible();
  await expect(compared.getByText(w.change.added, { exact: true })).toBeVisible();
  await button(page, w.handInAgain).click();
  await expect(page.getByText("Version 2 is handed in.")).toBeVisible();
  // Pressed before the save had its reply, and still only what was typed last is handed in.
  expect(taskOf(site).versions[0]!.paragraphs).toHaveLength(3);
  expect(taskOf(site).versions[0]!.paragraphs[1]!.id).toBe(taskOf(site).versions[1]!.paragraphs[1]!.id);
  await expect(compared.getByRole("listitem")).toHaveCount(3);
  await expectAccessible(page);
  await page.goto("/en/student/writing");
  await expect(page.getByText(m.state.submitted)).toBeVisible();
});

test("a lost connection never says saved, and the work goes when it is back", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(essayPage);
  await expect(text(page)).toBeVisible();
  await page.route("**/api/v1/tasks/**", (route) => route.abort());
  await text(page).fill("I went to an island.");
  await state(page, "Not saved yet");
  await handIn(page);
  await expect(page.getByText(w.notArrived)).toBeVisible();
  expect(submits(site)).toHaveLength(0);
  // Another language and another page keep it.
  await page.unroute("**/api/v1/tasks/**");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(text(page)).toHaveValue("I went to an island.");
  await expect.poll(() => texts(site)).toEqual(["I went to an island."]);
});

test("a draft that changed on another device shows both", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(essayPage);
  await expect(text(page)).toBeVisible();
  site.writeDraft(taskOf(site), { paragraphs: [{ id: learningIds.paragraph, text: "From my phone." }] });
  await text(page).fill("From my computer.");
  const both = page.getByRole("alert").filter({ hasText: w.twoDrafts });
  await expect(both).toContainText("From my phone.");
  await expect(both).toContainText("From my computer.");
  await expect(page.getByText(w.cannot.chooseFirst)).toBeVisible();
  await text(page).or(both).first().click();
  await expectAsksBeforeClosing(page);
  await expectAccessible(page);
  await button(page, en.exam.takeOther).click();
  await expect(text(page)).toHaveValue("From my phone.");
  await text(page).fill("From my phone, and more.");
  await saved(page);
  expect(texts(site)).toEqual(["From my phone, and more."]);
  expect(saves(site)).toHaveLength(2);
});

test("a server that fails and a session that ends lose nothing", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(essayPage);
  site.refuseNext(`PUT /tasks/${essay}/draft`, "PROVIDER_UNAVAILABLE");
  await text(page).fill("I went to an island.");
  await state(page, "Not saved yet");
  await saved(page);
  expect(texts(site)).toEqual(["I went to an island."]);

  site.identity.endSession(page.context());
  await text(page).fill("I went to an island by boat.");
  await expect(page.getByRole("dialog", { name: en.error.unauthenticated.title })).toBeVisible();
  await expect(page.getByText("I went to an island by boat.")).toBeAttached();
  expect(texts(site)).toEqual(["I went to an island."]);
});

test("a photo of handwriting, a late assignment and the timer", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/assignments");
  await page.getByRole("link", { name: "Example assignment" }).click();
  await expect(page.getByText(w.late.acceptAndMarkLate)).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: Buffer.from("made-up picture") });
  await expect(page.getByRole("link", { name: "Open page.png" })).toBeVisible();
  await handIn(page);
  await expect(page.getByText("Version 1 is handed in.")).toBeVisible();
  await expect(page.getByText(w.wasLate, { exact: true })).toBeVisible();
  expect(taskOf(site, lateTaskId).versions[0]!.files).toHaveLength(1);

  await page.goto(essayPage);
  const timer = page.getByRole("timer");
  await expect(timer).toContainText("1:00:00");
  await button(page, w.timer.start).click();
  await expect(timer).toContainText("59:5");
  await button(page, w.timer.pause).click();
  await button(page, w.timer.reset).click();
  await expect(timer).toContainText("1:00:00");
});

test("work is handed in only once its file has arrived, also from another page", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.fileCheck = "checking";
  const assignment = `/en/student/assignments/${lateTaskId}`;
  await page.goto(assignment);
  await text(page).fill("Look at my drawing.");
  await saved(page);
  await page.locator("input[type=file]").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: Buffer.from("made-up picture") });
  await expect(page.getByText(w.cannot.uploading)).toBeVisible();
  await expect(button(page, w.handIn)).toHaveCount(0);
  await page.getByRole("link", { name: w.back.assignment }).click();
  await expect(page.getByRole("link", { name: "Example assignment" })).toBeVisible();
  site.fileCheck = "ready";
  await expect.poll(() => taskOf(site, lateTaskId).draft.files).toHaveLength(1);
  await page.getByRole("link", { name: "Example assignment" }).click();
  await expect(page.getByRole("link", { name: "Open page.png" })).toBeVisible();
  await handIn(page);
  await expect(page.getByText("Version 1 is handed in.")).toBeVisible();
  expect(taskOf(site, lateTaskId).versions[0]!.files).toHaveLength(1);
});

test("a computer whose clock is fast still hands in on time", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(taskOf(site), { dueAt: new Date(Date.now() + 30 * 60_000).toISOString(), late: "refuse" });
  await page.clock.setSystemTime(Date.now() + 60 * 60_000);
  await page.goto(essayPage);
  await text(page).fill("On time.");
  await saved(page);
  await expect(page.getByText(w.cannot.tooLate)).toHaveCount(0);
  await handIn(page);
  await expect(page.getByText("Version 1 is handed in.")).toBeVisible();
});

test("a task that takes no late work says so, and a refusal is explained", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(taskOf(site), { dueAt: "2026-01-05T02:00:00.000Z", late: "refuse" });
  await page.goto(essayPage);
  await text(page).fill("Too late.");
  await saved(page);
  await expect(page.getByText(w.cannot.tooLate)).toBeVisible();
  await expect(button(page, w.handIn)).toHaveCount(0);

  Object.assign(taskOf(site), { dueAt: null, late: "accept" });
  await page.reload();
  site.refuseNext(`POST /tasks/${essay}/submit`, "ACTION_FORBIDDEN");
  await handIn(page);
  await expect(page.getByText(w.refusedNow)).toBeVisible();
  expect(taskOf(site).versions).toHaveLength(0);
});

test("after the access ends, the student still reads their own words and nothing else", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(essayPage);
  await page.locator("[name=plan]").fill("My plan");
  await text(page).fill("I went to an island.");
  await saved(page);
  site.hasAccess = false;
  await text(page).fill("I went to an island, and this is lost.");
  await expect(page.getByText(w.notKept)).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: w.notKept })).toContainText("and this is lost.");

  await page.goto("/en/student/writing");
  await expect(page.getByText(m.none.essay)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("list", { name: m.closedTitle }).getByRole("link", { name: taskOf(site).title }).click();
  await expect(page.getByText(w.closed)).toBeVisible();
  await expect(page.getByText("My plan")).toBeVisible();
  await expect(page.getByText("I went to an island.", { exact: true })).toBeVisible();
  await expect(page.getByText("Write about a made-up trip.")).toHaveCount(0);
  await expect(text(page)).toHaveCount(0);
  await expectAccessible(page);
  await page.goto(`/en/student/writing/${lateTaskId}`);
  await expect(page.getByText(w.goneHelp)).toBeVisible();
});

test("a tutor writes an essay with its marking scheme, in one language", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  ownCourse(page, site);
  await page.goto("/en/tutor/assignments");
  await button(page, k.add).click();
  await page.locator('[name="title.en"]').fill("A letter");
  await page.locator('[name="title.zh-HK"]').fill("一封信");
  await button(page, en.publishing.create).click();
  await expect(heading(page)).toHaveText("A letter");
  await expect(page.getByText("Still missing: What students have to do, English; Marking scheme, English.")).toBeVisible();
  // Nobody on the staff marks, so there is no choice of it.
  await expect(page.locator("[name=markedBy]")).toHaveCount(0);

  await page.locator('[name="prompt.en"]').fill("Write to a friend about \\(x^2\\).");
  await page.locator('[name="length.from"]').fill("300");
  await page.locator('[name="length.to"]').fill("200");
  await page.locator('[name="minutes"]').fill("45");
  await button(page, k.addCriterion).click();
  await button(page, en.publishing.save).click();
  await expect(page.getByRole("link", { name: /Longest length/ }).or(page.getByRole("button", { name: /Longest length/ })).first()).toBeVisible();
  await page.locator('[name="length.to"]').fill("400");
  await page.locator('[name="criteria.1.name.en"]').fill("Language");
  await page.locator('[name="criteria.1.name.zh-HK"]').fill("語言");
  await page.locator('[name="criteria.1.maximum"]').fill("5");
  await page.locator('[name="guide.en"]').fill("A greeting and an ending.");
  await expectAccessible(page);
  await button(page, en.publishing.save).click();
  await state(page, en.publishing.saved);
  await expect(page.locator(".katex").first()).toBeVisible();
  const { item, finished } = site.tasks[0]!;
  expect(item.content).toMatchObject({ length: { from: 300, to: 400 }, minutes: 45, markedBy: "self", guide: { "zh-HK": null }, criteria: [{}, { maximum: 5 }] });
  await button(page, "Finish version 1").click();
  await expect.poll(() => finished).toHaveLength(1);
});

test("a Super admin reads a task with its marking scheme before approving", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const [first, ...others] = algebraDraft.modules;
  const [lesson, ...lessons] = first!.lessons;
  const content = { ...algebraDraft, modules: [{ ...first!, lessons: [{ ...lesson!, materials: [{ kind: "task" as const, id: essay, number: 1 }] }, ...lessons] }, ...others] };
  const course = site.addCourse(content, { working: null });
  course.working = { number: 1, state: "inReview", publishAt: null, content };
  site.addTask(course.id);
  await page.goto(`/en/admin/course-approvals/${course.id}`);
  await page.getByRole("button", { name: `${en.action.open}: ${en.materials.kind.task} · Version 1` }).click();
  await expect(page.getByText("Look for three ideas.")).toBeVisible();
  await expect(page.getByText("找出三個意念。")).toBeVisible();
  await expectAccessible(page);
});

test("the pages fit a phone in Chinese, by keyboard", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  signedInAs("student", "tutor");
  await page.goto("/zh-HK/student/assignments");
  await expectFits(page);
  await expectAccessible(page);
  await page.goto(`/zh-HK/student/writing/${essay}`);
  await text(page).focus();
  await page.keyboard.type("今天，我去了旅行。");
  await expect(page.getByText("7 字，連標點 9 字")).toBeVisible();
  await expect.poll(() => texts(site)).toEqual(["今天，我去了旅行。"]);
  await expect(button(page, zh.work.handIn)).toBeVisible();
  await handInZh(page);
  await expect(page.getByText("已提交第 1 版。")).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  site.addTask(ownCourse(page, site).id);
  await page.goto(`/zh-HK/tutor/assignments/${essay}`);
  await expect(page.locator('[name="title.en"]')).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
});

async function handInZh(page: Page) {
  await button(page, zh.work.handIn).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
}
