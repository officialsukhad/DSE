import { expect } from "@playwright/test";
import { algebraDraft, exampleIds } from "../tests/support/catalogue-examples";
import { exampleEnrolment, exampleOwnedCourse } from "../tests/support/commerce-examples";
import { test } from "./support/site-test";

/**
 * How fast the first pages arrive on a slow phone: a quarter of this computer's speed, and a slow 4G line. The example
 * records answer at once, so this measures the pages and never the real server. Times differ from computer to computer,
 * so it runs only when it is asked for: `MEASURE_SPEED=1 pnpm exec playwright test speed --workers=1`.
 */
test.skip(!process.env.MEASURE_SPEED, "Only when it is asked for.");
const goalMilliseconds = 2500;
const rounds = 4;
/** The real server sends these with their courses inside. Here it has no database and the browser reads them, which is slower, so their time is shown and not judged. */
const readByServer = ["/courses", `/courses/${algebraDraft.slug}`];
const pages = ["", "/courses", `/courses/${algebraDraft.slug}`, "/tutors", "/sign-in", "/student", "/student/my-courses", `/student/my-courses/${exampleIds.algebra}`];

for (const address of pages) {
  test(`/zh-HK${address} is there in time on a slow phone`, async ({ page, site, signedInAs }) => {
    test.setTimeout(90_000);
    if (address.startsWith("/student")) signedInAs("student");
    site.enrolment = exampleEnrolment;
    site.owned = (locale) => [exampleOwnedCourse(locale)];
    await page.setViewportSize({ width: 390, height: 780 });
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Network.enable");
    await devtools.send("Network.setCacheDisabled", { cacheDisabled: true });
    await devtools.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 });
    await devtools.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const times: number[] = [];
    let kilobytes = 0;
    for (let round = 0; round < rounds; round += 1) {
      await page.goto(`/zh-HK${address}`);
      await page.waitForLoadState("networkidle");
      const { largest, bytes } = await page.evaluate(async () => {
        const largest = await new Promise<number>((resolve) => {
          new PerformanceObserver((list) => resolve(list.getEntries().at(-1)!.startTime)).observe({ type: "largest-contentful-paint", buffered: true });
        });
        const bytes = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).reduce((sum, { transferSize }) => sum + transferSize, 0);
        return { largest, bytes };
      });
      times.push(Math.round(largest));
      kilobytes = Math.round(bytes / 1024);
    }
    // Three of four visits are at least this fast.
    const third = times.toSorted((a, b) => a - b)[Math.ceil(rounds * 0.75) - 1]!;
    console.log(`@@ ${address || "/"}: ${third} ms (${times.join(", ")}), ${kilobytes} KB`);
    if (!readByServer.includes(address)) expect(third).toBeLessThanOrEqual(goalMilliseconds);
  });
}
