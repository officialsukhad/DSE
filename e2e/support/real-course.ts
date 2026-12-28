import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { en } from "../../src/i18n/messages/en";
import { algebraDraft, contentDrafts } from "../../tests/support/catalogue-examples";
import { messageAbout, readPaymentPage, sendPaymentMessage, type SimulatedState } from "../../tests/support/simulated-payments";
import { button } from "./identity-pages";
import { asAdministrator } from "./real-server";

// Courses and payments on the real server, for the tests that need them. The payment company is made up.

/** Sends what the page of a signed-in person would send. */
export async function call<Reply>(page: Page, method: string, path: string, body?: object): Promise<Reply> {
  const { status, reply } = await page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api/v1${path}`, {
        method,
        ...(body && { body: JSON.stringify(body) }),
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      });
      return { status: response.status, reply: await response.json() };
    },
    { method, path, body },
  );
  expect(status, `${method} ${path} ${JSON.stringify(reply)}`).toBeLessThan(300);
  return reply;
}

export type Versioned = { id: string; version: number };

/** Nothing can be bought before the refund terms are published. */
export const publishRefundTerms = (admin: Page) => publishPage(admin, "refunds", { en: "Made-up refund terms", "zh-HK": "虛構退款條款" });

/** Publishes made-up words on this page of the site, unless it has some already. Tests that run side by side share the page, so one may be first. */
export async function publishPage(admin: Page, key: "refunds" | "community", title: { en: string; "zh-HK": string }) {
  const [page] = await asAdministrator("select id from app.content_items where kind = 'pages' and slug = $1", key);
  const path = `/site-content/pages/${(page as { id: string }).id}`;
  await expect(async () => {
    let item = await call<Versioned & { live: { state: string } | null }>(admin, "GET", path);
    if (item.live?.state === "published") return;
    const content = { ...contentDrafts.pages, key, title };
    item = await call(admin, "PUT", `${path}/draft`, { version: item.version, content });
    await call(admin, "POST", `${path}/actions`, { action: "publish", version: item.version, publishAt: null });
  }).toPass({ timeout: 15_000 });
}

/** The draft of a course that nobody has seen yet. Its first lesson is the one that a test fills. */
export async function draftCourse(tutor: Page, includes: readonly string[] = algebraDraft.includes) {
  const mark = randomUUID().slice(0, 8);
  const title = { en: `Made-up course ${mark}`, "zh-HK": `虛構課程${mark}` };
  const slug = `made-up-${mark}`;
  const { subject, type } = algebraDraft;
  const { id, version } = await call<Versioned>(tutor, "POST", "/managed-courses", { title, type, subject });
  const modules = algebraDraft.modules.map((module) => ({
    ...module,
    id: randomUUID(),
    lessons: module.lessons.map((lesson) => ({ ...lesson, id: randomUUID() })),
  }));
  const content = { ...algebraDraft, title, slug, modules, includes, tutors: [] };
  await call(tutor, "PUT", `/managed-courses/${id}/draft`, { version, content });
  return { id, title, slug };
}

/** From the tutor's submission to visitors. With `places` it has one class, and opens when that starts. Without, it opens at once. */
export async function approveCourse(admin: Page, id: string, places?: number) {
  await publishRefundTerms(admin);
  let course = await call<Versioned>(admin, "GET", `/managed-courses/${id}`);
  for (const step of [{ action: "approve" }, { action: "publish", publishAt: null }]) {
    course = await call(admin, "POST", `/managed-courses/${id}/actions`, { ...step, version: course.version });
  }
  if (places === undefined) return;
  const day = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString();
  const batch = { ...contentDrafts.batches, courseId: id, places, enrolmentClosesAt: day(20), startsAt: day(21) };
  const made = await call<Versioned>(admin, "POST", "/site-content/batches", { content: batch });
  await call(admin, "POST", `/site-content/batches/${made.id}/actions`, { action: "publish", version: made.version, publishAt: null });
}

/** A published course, with one class if `places` is given. The pages that make these have their own tests. */
export async function publishCourse(tutor: Page, admin: Page, places?: number, includes?: readonly string[]) {
  const course = await draftCourse(tutor, includes);
  const { version } = await call<Versioned>(tutor, "GET", `/managed-courses/${course.id}`);
  await call(tutor, "POST", `/managed-courses/${course.id}/actions`, { action: "submit", version });
  await approveCourse(admin, course.id, places);
  return course;
}

/** Plays the payment company's page. `say` tells our server what happened there, as the company would. */
export async function playPaymentCompany(page: Page, origin: string) {
  await page.route("https://payments.example.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Made-up payment page</title>" }));
  let address = "";
  return {
    async arrive() {
      await page.waitForURL("https://payments.example.invalid/**");
      address = page.url();
      return readPaymentPage(address);
    },
    async say(state: SimulatedState) {
      expect((await sendPaymentMessage(origin, process.env.AUTH_SECRET!, messageAbout(address, state))).status).toBe(200);
    },
    comeBack: (visitor = page) => visitor.goto(readPaymentPage(address).returnUrl),
  };
}

/** Puts the course in the cart, pays for it and waits until the site knows. Returns what the payment page was about. */
export async function buyCourse(page: Page, origin: string, slug: string) {
  const company = await playPaymentCompany(page, origin);
  await page.goto(`/en/courses/${slug}`);
  await button(page, en.buying.addToCart).click();
  await expect(page.getByText(en.buying.added)).toBeVisible();
  await page.goto("/en/checkout");
  await button(page, "Pay HK$630").click();
  const paid = await company.arrive();
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(en.payment.paidTitle)).toBeVisible();
  return paid;
}
