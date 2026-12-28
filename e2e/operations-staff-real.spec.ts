import { randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { exampleProgramme } from "../tests/support/operations-examples";
import { button, choose, confirmHeld, field } from "./support/identity-pages";
import { call, type Versioned } from "./support/real-course";
import { asAdministrator, forgetAttempts, hasRealServer, inNewBrowser, newStaff, newStudent } from "./support/real-server";
import { test } from "./support/real-test";

// Smaller journeys of S08 to S13 against the real server and database. The long ones are in `operations-real.spec.ts`.
test.skip(!hasRealServer || !process.env.ADMIN_DATABASE_URL, "needs the local database and its administrator");
test.use({ actionTimeout: 15_000 });
test.beforeAll(forgetAttempts);

const { helpChat: help, supportDesk: desk } = en;
const newMark = () => randomUUID().slice(0, 8);
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words }).first();
const hongKongDay = (away = 0) => new Date(Date.now() + 8 * 3_600_000 + away * 86_400_000).toISOString().slice(0, 10);

test("a question in the help becomes a ticket, which support answers and the student rates", async ({ page: student, browser, baseURL }) => {
  const support = await inNewBrowser(browser, baseURL!);
  await Promise.all([newStudent(student), newStaff(support, "support", "/en/support-desk/tickets", en.staffTickets.title)]);
  const subject = `Help ${newMark()}`;
  await student.goto("/en/student");
  await student.getByRole("banner").getByRole("button", { name: help.open, exact: true }).click();
  await button(student, help.topics.refund).click();
  await field(student, help.subject).fill(subject);
  await field(student, help.message).fill("Where is it?");
  await button(student, help.send).click();
  await student.getByRole("dialog").getByRole("link", { name: help.openTicket }).click();
  await expect(student).toHaveURL(/\/en\/student\/tickets\/[0-9a-f-]{36}$/);

  await support.goto("/en/support-desk/tickets");
  await support.getByRole("link", { name: subject }).first().click();
  await button(support, en.staffTickets.take).click();
  await field(support, en.staffTickets.replyTo).fill("It is on its way.");
  // The answer changes the ticket, and the page then reads it again. Sorting it before that is refused, as it should be.
  // Taking it did the same, and that reading can come late. So wait for the third version: written, taken and answered.
  const readAgain = support.waitForResponse(async (response) => response.request().method() === "GET" && response.url().endsWith("/case") && (await response.json()).version === 3);
  await button(support, en.staffTickets.sendReply).click();
  await expect(field(support, en.staffTickets.replyTo)).toHaveValue("");
  await readAgain;
  await expect(support.getByText("It is on its way.")).toBeVisible();
  await button(support, desk.sort).click();
  await choose(support, desk.priority, desk.priorities.urgent);
  await button(support, desk.sort).click();
  await expect(said(support, desk.sorted)).toBeVisible();

  await student.reload();
  await expect(student.getByText("It is on its way.")).toBeVisible();
  await button(student, en.ticketStars.send).click();
  await choose(student, en.ticketStars.stars, en.ticketStars.choice["4"]);
  await button(student, en.ticketStars.send).click();
  await expect(said(student, en.ticketStars.thanks)).toBeVisible();
});

test("Finance agrees a share with a tutor", async ({ page: finance, browser, baseURL }) => {
  const tutor = await inNewBrowser(browser, baseURL!);
  const e = en.earnings;
  const [, { email }] = await Promise.all([newStaff(finance, "finance", "/en/finance/earnings", e.title), newStaff(tutor, "tutor", "/en/tutor/earnings", e.title)]);
  await expect(tutor.getByText(e.nothingAgreedTutor)).toBeVisible();
  await finance.getByRole("tab", { name: e.rules }).click();
  await button(finance, e.addRule).click();
  await finance.getByRole("button", { name: e.tutor }).click();
  // All made-up tutors have the same name, and one from an earlier run may already have a rule from today.
  const [{ id }] = (await asAdministrator("select id from identity.users where email = $1", email)) as [{ id: string }];
  await finance.locator(`[role="option"][data-key="${id}"]`).click();
  await field(finance, e.sharePercent).fill("50");
  await finance.getByLabel(e.startsOn).fill(hongKongDay());
  await field(finance, e.reason).fill("A made-up contract");
  await confirmHeld(finance, e.addRule);
  await expect(said(finance, /^The rule for .+ is added\.$/)).toBeVisible();
  await tutor.reload();
  await expect(tutor.getByText(e.nothingAgreedTutor)).toHaveCount(0);
});

test("JUPAS data is tried by one person and published by another, and a student counts with it", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(120_000);
  const [content, admin] = await Promise.all([1, 2].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page];
  const data = en.jupasData;
  await Promise.all([newStudent(student), newStaff(content, "content", "/en/content/reference-data", en.releases.title), newStaff(admin, "admin", "/en/admin/reference-data", en.releases.title)]);
  const code = `JS${String(randomInt(10_000)).padStart(4, "0")}`;
  const source = { ...exampleProgramme.source, checkedOn: hongKongDay(-1) };
  // A year has one draft at a time, and a run that broke off may have left it.
  const year = new Date().getFullYear() + 1;
  const { items } = await call<{ items: (Versioned & { state: string; year: number })[] }>(content, "GET", "/managed-jupas");
  const release = items.find((one) => one.state === "draft" && one.year === year) ?? (await call<Versioned>(content, "POST", "/managed-jupas", { year }));
  await call(content, "PUT", `/managed-jupas/${release.id}`, { version: release.version, source });
  await call(content, "PUT", `/managed-jupas/${release.id}/programmes/${code}`, { ...exampleProgramme, code, revision: 0, source });
  await content.goto(`/en/content/reference-data/jupas/${release.id}`);
  await button(content, `${data.change}: ${code}`).click();
  await button(content, data.tryNow).click();
  // The four grades that the form begins with are too few for this rule, and the server says so.
  await expect(content.getByText(en.jupas.noScore)).toBeVisible();
  await content.reload();
  await button(content, en.releases.action.submit).click();
  await button(content, en.releases.action.submit).click();
  await expect(said(content, en.releases.done.submit)).toBeVisible();

  await admin.goto(`/en/admin/reference-data/jupas/${release.id}`);
  await button(admin, en.releases.action.publish).click();
  await confirmHeld(admin, en.releases.action.publish);
  await expect(said(admin, en.releases.done.publish)).toBeVisible();

  await student.goto(`/zh-HK/student/jupas/${code}`);
  await expect(student.getByRole("main")).toContainText("示例課程");
  await student.goto(`/en/student/jupas/${code}`);
  await student.getByRole("button", { name: new RegExp(`^${en.jupas.addChoice}`) }).click();
  await expect(said(student, new RegExp(code))).toBeVisible();
});

test("feedback gets an answer, and a request about personal data is taken back", async ({ page: student, browser, baseURL }) => {
  const support = await inNewBrowser(browser, baseURL!);
  const { feedback, staffFeedback, dataRequests } = en;
  await Promise.all([newStudent(student), newStaff(support, "support", "/en/support-desk/feedback", staffFeedback.title)]);
  const words = `More examples ${newMark()}`;
  await student.goto("/en/account/feedback");
  await button(student, feedback.start.suggestion).click();
  await field(student, feedback.message.suggestion).fill(words);
  await button(student, feedback.start.suggestion).click();
  await expect(said(student, feedback.sent)).toBeVisible();

  await support.reload();
  const message = support.getByRole("list", { name: staffFeedback.list }).getByRole("listitem").filter({ hasText: words });
  await message.getByRole("button", { name: new RegExp(staffFeedback.answer) }).click();
  await choose(support, staffFeedback.result, feedback.states.done);
  await support.getByLabel(staffFeedback.words).fill("We added some.");
  await message.getByRole("button", { name: new RegExp(staffFeedback.answer) }).click();
  await expect(said(support, staffFeedback.answered)).toBeVisible();
  await student.reload();
  await expect(student.getByText("We added some.")).toBeVisible();

  await student.goto("/en/account/data");
  await button(student, dataRequests.start.deletion).click();
  await confirmHeld(student, dataRequests.start.deletion);
  const request = student.getByRole("list", { name: dataRequests.mine }).getByRole("listitem");
  await expect(request).toContainText(dataRequests.states.open);
  await request.getByRole("button", { name: dataRequests.withdraw }).click();
  await request.getByRole("button", { name: dataRequests.withdraw }).last().click();
  await expect(said(student, /is withdrawn/)).toBeVisible();
});
