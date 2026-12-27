import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { exampleLearner } from "../tests/support/operations-examples";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { access: a, exports: x, learners: l } = en;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
const found = (page: Page) => page.getByRole("list", { name: l.list }).getByRole("listitem");
const student = `/en/admin/students/${exampleLearner.id}`;
const name = exampleLearner.name!;

test("a Super admin finds a student, looks at a change first, and gives more time", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/students");
  await expect(found(page)).toHaveCount(2);
  const search = page.getByRole("searchbox", { name: en.staffOrders.search });
  await search.fill("st");
  await expect(page.getByText("Enter at least 3 characters")).toBeVisible();
  await search.fill("student@example.test");
  await expect(found(page)).toHaveCount(1);
  expect(page.url()).not.toContain("example.test");
  await expectAccessible(page);
  await page.getByRole("link", { name }).click();
  await expect(heading(page)).toHaveText(name);

  await button(page, a.look).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await choose(page, a.what, a.kinds.extend);
  await choose(page, a.course, "Example title");
  await page.getByLabel(a.lastDay).fill("2028-02-05");
  await button(page, a.look).click();
  const preview = page.getByRole("region", { name: a.preview });
  await expect(preview).toContainText("until the end of 5 February 2028");
  await expect(preview.getByRole("list", { name: "1 student changes" })).toContainText(name);
  // A preview counts only for what it was asked for.
  await page.getByLabel(a.lastDay).fill("2028-03-05");
  await expect(preview).toHaveCount(0);
  await button(page, a.look).click();
  await expectAccessible(page);
  await button(page, "Change 1 student").click();
  await field(page, a.reason).fill("Agreed in a ticket.");
  site.previews.clear();
  await confirmHeld(page, "Change 1 student");
  await expect(said(page, a.changedSince)).toBeVisible();
  expect(site.accessChanges).toEqual([]);
  await button(page, a.look).click();
  await button(page, "Change 1 student").click();
  await field(page, a.reason).fill("Agreed in a ticket.");
  site.identity.forgetConfirmations();
  await confirmHeld(page, "Change 1 student");
  await proveIdentity(page);
  await expect(said(page, "Done. 1 student is changed.")).toBeVisible();
  expect(site.accessChanges).toHaveLength(1);
  expect(site.accessChanges[0]).toMatchObject({ change: { change: "extend", endsOn: "2028-03-05" }, learnerIds: [exampleLearner.id], reason: "Agreed in a ticket." });
});

test("a course moves to another account, a note is added, and an account is blocked with a reason", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(student);
  await choose(page, a.what, a.kinds.transfer);
  await choose(page, a.course, "Example title");
  await page.getByRole("searchbox", { name: a.findAccount }).fill("pupil@example.test");
  await choose(page, a.toAccount, "Test Pupil, pupil@example.test");
  await button(page, a.look).click();
  await expect(page.getByRole("region", { name: a.preview })).toContainText(a.kinds.transfer);
  expect(site.requestsTo("POST /access-changes/previews")[0]!.body).toMatchObject({ change: { change: "transfer", toLearnerId: site.learners[1]!.id } });

  await button(page, l.addNote).click();
  await field(page, l.note).fill("Prefers email.");
  await button(page, l.addNote).click();
  await expect(said(page, l.noteAdded)).toBeVisible();
  await expect(page.getByRole("list", { name: l.notes })).toContainText("Prefers email.");

  await button(page, l.actions.block).click();
  await field(page, l.reason).fill("The account was taken over.");
  site.learners[0]!.version = 4;
  await confirmHeld(page, l.actions.block);
  await expect(page.getByText(en.shared.changedElsewhere)).toBeVisible();
  await expect(field(page, l.reason)).toHaveValue("The account was taken over.");
  site.identity.forgetConfirmations();
  await confirmHeld(page, l.actions.block);
  await proveIdentity(page);
  await expect(said(page, /is blocked/)).toBeVisible();
  await expect(button(page, l.actions.unblock)).toBeVisible();
});

test("several students change together, and who is left out is named", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const { course } = exampleLearner.access[0]!;
  site.addCourse(algebraDraft, { id: course.id, working: null, live: { number: 1, state: "published", since: "2026-12-01T00:00:00.000Z", content: algebraDraft } });
  await page.goto("/en/admin/students");
  await button(page, "Pick all 2 shown").click();
  await page.getByRole("tab", { name: "Change several together (2)" }).click();
  await choose(page, a.what, a.kinds.end);
  await choose(page, a.course, algebraDraft.title.en!);
  await expect(page.getByRole("option", { name: a.kinds.transfer })).toHaveCount(0);
  await button(page, a.look).click();
  await expect(page.getByRole("list", { name: "1 is left out" })).toContainText("Test Pupil: does not have this course");
  await expectAccessible(page);
  await button(page, "Change 1 student").click();
  await field(page, a.reason).fill("The course was given by mistake.");
  site.identity.forgetConfirmations();
  await confirmHeld(page, "Change 1 student");
  await proveIdentity(page);
  await expect(said(page, "Done. 1 student is changed.")).toBeVisible();
  expect(site.accessChanges[0]!.learnerIds).toEqual([exampleLearner.id]);
});

test("a file is taken out with a reason and the password, and the browser saves it", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/enrolments");
  await expect(page.getByRole("list", { name: l.enrolments })).toContainText(name);
  await choose(page, l.accessState, l.accessStates.ended);
  await expect(page.getByText(l.noEnrolments)).toBeVisible();
  await button(page, x.make).click();
  await page.getByLabel(x.from).fill("2026-12-01");
  await field(page, x.reason).fill("Counting the students of a course.");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await button(page, x.make).click();
  await expect(page.getByText(en.error.passwordRequired.title)).toBeVisible();
  const download = page.waitForEvent("download");
  await proveIdentity(page);
  expect((await download).suggestedFilename()).toMatch(/^enrolments-2026-12-01-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(said(page, x.done)).toBeVisible();
});

test("Support looks a student up and cannot change access. Others are refused", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  await page.goto("/en/support-desk/students");
  await expect(page.getByText(l.introSupport)).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.getByRole("link", { name }).click();
  await expect(heading(page)).toHaveText(name);
  await expect(page.getByRole("heading", { name: l.changeAccess })).toHaveCount(0);
  await expect(button(page, l.actions.block)).toHaveCount(0);
  await expectAccessible(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/zh-HK/support-desk/students/${exampleLearner.id}`);
  await expect(page.getByRole("heading", { name: zh.learners.access, exact: true, level: 2 })).toBeVisible();
  await expectFits(page);
  await page.goto(`/en/support-desk/students/00000000-0000-4000-8000-000000009999`);
  await expect(page.getByText(en.error.notFound.title)).toBeVisible();
  const before = site.requestsTo("GET /enrolments").length;
  await page.goto("/en/admin/enrolments");
  await expect(page.getByText(en.error.forbidden.title)).toBeVisible();
  expect(site.requestsTo("GET /enrolments")).toHaveLength(before);
});
