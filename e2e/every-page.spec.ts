import { readdirSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { workspaceSegments, type SignedInWorkspace } from "../src/contracts/routes";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { algebraDraft, exampleIds, examplePage } from "../tests/support/catalogue-examples";
import * as commerce from "../tests/support/commerce-examples";
import * as launch from "../tests/support/launch-examples";
import * as learning from "../tests/support/learning-examples";
import * as operations from "../tests/support/operations-examples";
import type { LaunchServer } from "./support/launch-server";
import { test } from "./support/site-test";

/**
 * Opens every page of the site, in both languages: accessibility on a phone and a computer, all nine widths, and
 * nothing that moves while it loads. The list comes from the folders, so a new page fails here until it has an address.
 */
const root = "src/app/[locale]";
const { commerceIds } = commerce;
const { launchIds } = launch;
const { learningIds } = learning;
const { operationsIds } = operations;
const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];

/** What stands in an address for each name in brackets. A longer key wins, for a name that means two things. */
const parts: Readonly<Record<string, string>> = {
  "[courseSlug]": algebraDraft.slug!,
  "[articleSlug]": "example-article",
  "[policy]": "terms",
  "[code]": operations.exampleCertificate.code,
  "[orderId]": commerceIds.order,
  "[receiptId]": commerceIds.receipt,
  "[announcementId]": operationsIds.announcement,
  "[courseId]": exampleIds.algebra,
  "[lessonId]": algebraDraft.modules[0]!.lessons[0]!.id,
  "[taskId]": learningIds.essay,
  "[attemptId]": learningIds.attempt,
  "[campaignId]": operationsIds.campaign,
  "[certificateId]": operationsIds.certificate,
  "[threadId]": operationsIds.thread,
  "[gameId]": operationsIds.game,
  "[requestId]": operationsIds.dataRequest,
  "[disputeId]": operationsIds.dispute,
  "[programmeCode]": "JS0001",
  "[testId]": learningIds.test,
  "[caseId]": operationsIds.moderationCase,
  "[documentId]": learningIds.document,
  "[periodKey]": "2026-W52",
  "[groupId]": launchIds.group,
  "[questionId]": learningIds.question,
  "[importId]": learningIds.import,
  "[refundId]": commerceIds.refund,
  "[settlementId]": operationsIds.settlement,
  "[batchId]": launchIds.batch,
  "[recordId]": operations.exampleLearner.id,
  "[ticketId]": commerceIds.ticket,
  "[videoId]": learningIds.video,
  "launch/[releaseId]": `launch/${launchIds.release}`,
  "exam-dates/[releaseId]": `exam-dates/${operations.exampleExamRelease.id}`,
  "jupas/[releaseId]": `jupas/${operations.exampleJupasRelease.id}`,
};

type Place = { address: string; workspace: SignedInWorkspace | null };
function placesOf(file: string): Place[] {
  const path = file.replaceAll("\\", "/").replace(/\/?page\.tsx$/, "");
  const filled = Object.entries(parts)
    .toSorted(([a], [b]) => b.length - a.length)
    .reduce((address, [name, value]) => address.replace(name, value), path);
  const code = readFileSync(`${root}/${file}`, "utf8");
  const only = /workspace !== workspaceSegments\.(\w+)/.exec(code)?.[1];
  const allowed = only ? `"${only}"` : /requireWorkspace\(\w+, ([^)]+)\)/.exec(code)?.[1];
  if (path === "[workspace]") return (Object.keys(workspaceSegments) as (keyof typeof workspaceSegments)[]).filter((one) => one !== "public").map((workspace) => ({ address: `/${workspaceSegments[workspace]}`, workspace }));
  if (!allowed) return [{ address: `/${filled.replace(/^\(\w+\)\/?/, "")}`.replace(/\/$/, ""), workspace: null }];
  return (JSON.parse(`[${allowed}]`) as SignedInWorkspace[]).map((workspace) => ({ address: `/${filled.replace("[workspace]", workspaceSegments[workspace])}`, workspace }));
}
/** Folders with "_" are not pages, and an unknown address is in `shell.spec.ts`. */
const places = (readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith("page.tsx") && !/[\\/]_|\.\.\./.test(file)).flatMap(placesOf);

/** Something on every page. An empty page would hide what is wrong with a full one. */
function fill(site: LaunchServer, workspace: SignedInWorkspace | null, viewerId: string | undefined) {
  site.offerOptions = { subscriptions: true, referrals: true, gifts: true, groups: true, schoolLicences: true };
  site.turnAiOn();
  site.pages = (locale) => (["terms", "refunds", "about", "contact"] as const).map((key) => ({ ...examplePage(locale), key }));
  site.enrolment = commerce.exampleEnrolment;
  site.inCart = [{ courseId: exampleIds.algebra, list: "items", batchId: exampleIds.batch }];
  site.order = commerce.paidOrder;
  site.receipt = commerce.exampleReceipt;
  site.ticket = commerce.exampleTicket;
  site.notifications = [commerce.exampleNotification];
  site.owned = (locale) => [commerce.exampleOwnedCourse(locale)];
  site.gifts = [structuredClone(launch.exampleGift)];
  site.groups = [structuredClone(launch.exampleGroup)];
  site.members = [structuredClone(launch.exampleMember)];
  site.invitations = [structuredClone(launch.exampleInvitation)];
  site.batches = [structuredClone(launch.exampleBatch)];
  site.alerts = [structuredClone(launch.exampleAlert)];
  site.jupasReleases = [structuredClone(operations.exampleJupasRelease)];
  site.examReleases = [structuredClone(operations.exampleExamRelease)];
  site.mistakes = [structuredClone(learning.exampleMistake)];
  site.cards = [structuredClone(learning.exampleFlashcard)];
  site.attempts.push({ attempt: structuredClone(learning.exampleAttempt), testId: null, result: structuredClone(learning.exampleResult), seconds: new Map() });
  if (workspace !== "tutor" && workspace !== "admin") return;
  const course = site.addCourse(algebraDraft, { id: exampleIds.algebra, ownerId: workspace === "tutor" ? viewerId! : exampleIds.tutor, ownerName: "Tai Man Chan", working: { number: 1, state: workspace === "tutor" ? "draft" : "inReview", publishAt: null, content: algebraDraft } });
  if (workspace !== "tutor") return;
  site.addQuestion(learning.exampleQuestion.content, { id: learningIds.question });
  site.addTest(course.id, learning.exampleTest.content, { id: learningIds.test });
  site.addTask(course.id);
  site.videos.push({ ...structuredClone(learning.exampleVideo), courseId: course.id });
  site.documents.push({ ...structuredClone(learning.exampleDocument), courseId: course.id });
  site.imports.push(structuredClone(learning.exampleImport));
}

// Each page has a browser of its own.
test.describe.configure({ mode: "parallel" });

test("every page has an address here", () => {
  expect(places.length).toBeGreaterThan(130);
  expect(places.filter(({ address }) => /[[\]()]/.test(address))).toEqual([]);
});

for (const { address, workspace } of places) {
  test(`@a11y ${address || "/"} fits, keeps still and has no accessibility violations`, async ({ page, site, signedInAs }) => {
    test.setTimeout(60_000);
    const isForVisitors = /^\/(sign-in|register|recover)$/.test(address);
    if (!isForVisitors) signedInAs(workspace ?? "student");
    fill(site, workspace, site.identity.readyViewer(page.context())?.id);
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
          if (!entry.hadRecentInput) document.documentElement.dataset.shift = String(Number(document.documentElement.dataset.shift ?? 0) + entry.value);
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const [locale, words] of [["en", en], ["zh-HK", zhHK]] as const) {
      for (const width of [390, 1280]) {
        const where = `${locale} ${width}`;
        // Leave the page before its size changes. Otherwise it starts loading what the wider menu links to, and the browser
        // drops those requests when the next page opens, without always saying so. Then the network never seems idle.
        await page.goto("about:blank");
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${locale}${address}`);
        await expect(page.locator("h1").first(), where).toBeVisible();
        await expect(page.getByText(words.a11y.loadingContent, { exact: true }), where).toHaveCount(0);
        await page.waitForLoadState("networkidle");
        // A page that could not show its record would pass everything else.
        await expect.soft(page.getByRole("heading", { level: 1 }).first(), where).not.toHaveText(new RegExp(`^(${Object.values(words.error).flatMap((one) => (typeof one === "object" && "title" in one ? [one.title] : [])).join("|")})$`));
        const problems = page.locator("main [role=alert]").filter({ hasText: /./ });
        expect.soft(await problems.allTextContents(), where).toEqual([]);
        await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)));
        // No page has a frame, so the older way sees the same and takes half the time.
        expect.soft((await new AxeBuilder({ page }).setLegacyMode().analyze()).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ html, failureSummary }) => `${html} ${failureSummary}`) })), where).toEqual([]);
        expect.soft(await page.evaluate(() => Number(document.documentElement.dataset.shift ?? 0)), `${where}: movement`).toBeLessThanOrEqual(0.1);
      }
      const tooWide: number[] = [];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        const over = await page.evaluate(async () => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return document.documentElement.scrollWidth - document.documentElement.clientWidth;
        });
        if (over > 0) tooWide.push(width);
      }
      expect.soft(tooWide, `${locale}: widths with something too wide`).toEqual([]);
    }
  });
}
