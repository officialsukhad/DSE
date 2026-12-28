import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { launchIds } from "../tests/support/launch-examples";
import { button, choose, confirmHeld, field, heading } from "./support/identity-pages";
import { goodCode } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const l = en.launch;
const address = "/en/admin/launch";
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
/** "Save a result" is a button too. */
async function chooseResult(page: Page, option: string) {
  await page.getByRole("button", { name: /Result$/ }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
async function giveSecondStep(page: Page) {
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await button(page, en.identity.continue).click();
}

test("the page says what is in the way, and two people have to agree", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin");
  await page.getByRole("link", { name: en.nav.launch }).click();
  await expect(heading(page)).toHaveText(l.title);
  const blockers = page.getByRole("list", { name: l.blockersName });
  await expect(blockers.getByRole("listitem")).toHaveText([l.blockers.checksMissing, l.blockers.checksFailed, l.blockers.blockingIssues, l.blockers.notAgreed]);
  await expect(button(page, l.goOn.pilot)).toHaveCount(0);
  await expectAccessible(page);

  await button(page, l.addAgreement).click();
  await field(page, l.name).fill("Test Admin");
  await field(page, l.whereSaid).fill("Meeting of 2 February.");
  await button(page, l.addAgreement).click();
  await giveSecondStep(page);
  await expect(page.getByText(l.samePerson)).toBeVisible();
  await field(page, l.name).fill("Test Client");
  await button(page, l.addAgreement).click();
  await expect(said(page, l.agreementSaved)).toBeVisible();
  await expect(blockers).not.toContainText(l.blockers.notAgreed);
  await expect(button(page, l.addAgreement)).toHaveCount(0);
  expect(site.launch.agreements.map(({ role }) => role)).toEqual(["owner", "client"]);
});

test("the pilot starts only when nothing is in the way, and can be paused at once", async ({ page, site, signedInAs }) => {
  for (const check of site.checks) Object.assign(check, { version: 1, state: "passed", evidence: "Tried.", at: "2027-02-01T02:00:00.000Z" });
  site.issues = [];
  site.launch.agreements.push({ role: "client", name: "Test Client", at: "2027-02-01T02:00:00.000Z" });
  signedInAs("admin");
  await page.goto(address);
  await button(page, l.goOn.pilot).click();
  await field(page, l.reason).fill("Everything is done.");
  await confirmHeld(page, l.goOn.pilot);
  await giveSecondStep(page);
  await expect(said(page, "The site is now here: Pilot.")).toBeVisible();
  await expect(page.getByText(l.stageHelp.pilot)).toBeVisible();
  expect(site.launch.stage).toBe("pilot");

  await button(page, l.pause).click();
  await field(page, l.reason).fill("Payments fail.");
  await button(page, l.pause).click();
  await expect(said(page, l.nowPaused)).toBeVisible();
  await expect(page.getByText(l.pausedHelp)).toBeVisible();
  await button(page, l.resume).click();
  await field(page, l.reason).fill("Repaired.");
  await confirmHeld(page, l.resume);
  await expect(said(page, l.nowResumed)).toBeVisible();
  expect(site.launch.isPaused).toBe(false);
});

test("the scope has its days in order, and a change takes back the agreements", async ({ page, site, signedInAs }) => {
  site.addCourse(algebraDraft, { id: site.launch.scope!.course.id, working: null, live: { number: 1, state: "published", since: "2026-12-01T00:00:00.000Z", content: algebraDraft } });
  signedInAs("admin");
  await page.goto(address);
  await button(page, l.changeScope).click();
  await field(page, l.to).fill("2027-02-01");
  await button(page, l.changeScope).click();
  await expect(page.getByText(l.daysMisfit).first()).toBeVisible();
  await field(page, l.to).fill("2027-04-30");
  await button(page, l.changeScope).click();
  await expect(said(page, l.scopeSaved)).toBeVisible();
  await expect(part(page, l.agreements).getByText(l.notAgreed)).toHaveCount(2);
  expect(site.launch.scope).toMatchObject({ maximumLearners: 10, to: "2027-04-30" });
});

test("a check needs its proof, and changes what is in the way", async ({ page, site, signedInAs }) => {
  for (const check of site.checks) if (check.key !== "W02") Object.assign(check, { version: 1, state: "passed", evidence: "Tried.", at: "2027-02-01T02:00:00.000Z" });
  signedInAs("admin");
  await page.goto(address);
  const blockers = page.getByRole("list", { name: l.blockersName });
  await expect(blockers).toContainText(l.blockers.checksMissing);
  await button(page, `${l.saveCheck}: ${l.check.W02}`).click();
  await chooseResult(page, l.checkStates.passed);
  await button(page, l.saveCheck).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, l.evidence).fill("On version aaaaaaa, by the browser tests.");
  await button(page, l.saveCheck).click();
  await expect(said(page, l.checkSaved)).toBeVisible();
  await expect(blockers).not.toContainText(l.blockers.checksMissing);
  // The agreement was to something else.
  await expect(part(page, l.agreements).getByText(l.notAgreed)).toHaveCount(2);
});

test("a fault that blocks the launch cannot stay as it is", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(address);
  const issues = part(page, l.issues);
  await issues.getByRole("button", { name: `${l.changeIssue}: #1` }).click();
  await choose(page, l.issueState, l.issueStates.accepted);
  await field(page, l.issueNote).fill("We tried it again.");
  await issues.getByRole("button", { name: l.changeIssue, exact: true }).click();
  await expect(page.getByText(l.mustBeFixed).first()).toBeVisible();
  await choose(page, l.issueState, l.issueStates.checked);
  await issues.getByRole("button", { name: l.changeIssue, exact: true }).click();
  await expect(said(page, l.issueSaved)).toBeVisible();
  await expect(page.getByRole("list", { name: l.blockersName })).not.toContainText(l.blockers.blockingIssues);

  await button(page, l.addIssue).click();
  await field(page, l.issueTitle).fill("The menu covers the button");
  await field(page, l.details).fill("On a small phone, on the page of a course.");
  await choose(page, l.severity, l.severities.minor);
  await button(page, l.addIssue).click();
  await expect(said(page, "Fault #2 is added.")).toBeVisible();
  await expect(issues.getByRole("listitem").filter({ hasText: "#2 The menu covers the button" })).toBeVisible();
  expect(site.issues[0]).toMatchObject({ check: null, severity: "minor" });
});

test("students are put on the list of the pilot and taken off", async ({ page, site, signedInAs }) => {
  site.pilotLearners = [];
  signedInAs("admin");
  await page.goto(address);
  const learners = part(page, l.learners);
  await expect(learners.getByText(l.noLearners)).toBeVisible();
  await button(page, l.addLearner).click();
  await expect(learners.getByRole("alert").filter({ hasText: en.form.required })).toBeVisible();
  await page.getByRole("searchbox", { name: l.findLearner }).fill("pupil");
  await learners.getByRole("button", { name: l.learner }).last().click();
  await page.getByRole("option", { name: "pupil@example.test" }).click();
  await button(page, l.addLearner).click();
  await expect(said(page, l.learnerAdded)).toBeVisible();
  await expect(learners.getByRole("list", { name: l.learners })).toContainText(l.hasNotBought);
  await learners.getByRole("button", { name: l.removeLearner }).click();
  await learners.getByRole("button", { name: l.removeLearner, exact: true }).click();
  await expect(said(page, l.learnerRemoved)).toBeVisible();
  expect(site.pilotLearners).toEqual([]);
});

test("a version is looked at afterwards, and its record prints", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(address);
  const releases = part(page, l.releases);
  await expect(releases.getByText(`Someone should look at it now: ${l.points.firstHour}.`)).toBeVisible();
  await releases.getByRole("button", { name: l.addReview }).click();
  await chooseResult(page, l.fine);
  await field(page, l.reviewNote).fill("Bought nothing, saved an answer.");
  await releases.getByRole("button", { name: l.addReview, exact: true }).click();
  await expect(said(page, l.reviewSaved)).toBeVisible();
  expect(site.releases[0]!.reviews).toHaveLength(2);
  await releases.getByRole("link").click();
  await expect(heading(page)).toHaveText(l.record);
  await expect(page.getByText("a".repeat(40))).toBeVisible();
  await expect(page.getByText("20270131100000_former_orders")).toBeVisible();
  await expectAccessible(page);
  await page.emulateMedia({ media: "print" });
  await expect(button(page, l.print)).toBeHidden();
  await expect(page.getByText("a".repeat(40))).toBeVisible();
});

test("the launch is refused to others, and works in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("admin");
  for (const [path, text] of [["", zhHK.launch.issuesIntro], [`/${launchIds.release}`, zhHK.launch.recordIntro]] as const) {
    await page.goto(`/zh-HK/admin/launch${path}`);
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole("main").getByText(zhHK.a11y.loadingContent)).toHaveCount(0);
    await expectFits(page);
    await expectAccessible(page);
  }
  const before = site.requestsTo("GET /launch").length;
  signedInAs("marketing");
  expect((await page.goto("/en/marketing/launch"))!.status()).toBe(404);
  await page.goto(address);
  await expect(heading(page)).not.toHaveText(l.title);
  expect(site.requestsTo("GET /launch")).toHaveLength(before);
});
