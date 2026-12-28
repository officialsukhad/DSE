import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type BrowserContext, type Page, type Request } from "@playwright/test";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import { defaultEmail } from "./identity-pages";
import { IdentityServer } from "./identity-server";
import { LaunchServer } from "./launch-server";

export const test = base.extend<{ site: LaunchServer; waiting: void; signedInAs: (...workspaces: SignedInWorkspace[]) => void }>({
  /** Also for a test that never asks for it, so that no test reaches the real server by accident. */
  site: [
    async ({ context }, provide) => {
      const site = new LaunchServer(new IdentityServer());
      await site.attach(context);
      await provide(site);
    },
    { auto: true },
  ],
  /** Says in the log what the browser was waiting for when a test failed. Everything here is made up. */
  waiting: [
    async ({ context }, provide, info) => {
      const requests = watchRequests(context);
      await context.addInitScript(rememberClicks);
      const withoutWords: string[] = [];
      context.on("console", (message) => {
        if (message.text().includes("MISSING_MESSAGE")) withoutWords.push(message.text());
      });
      await provide();
      if (info.status !== info.expectedStatus) {
        const pages = await Promise.all(context.pages().map(async (page) => `${page.url()}: ${await stateOf(page)}`));
        console.log([info.title, ...pages, ...requests()].join("\n  "));
      }
      // A page would show the name of the text in place of its words.
      expect(withoutWords).toEqual([]);
    },
    { auto: true },
  ],
  /** Starts signed in. Signing in has its own tests. */
  signedInAs: async ({ context, site }, provide) => {
    await provide((...workspaces) => {
      const isStaff = workspaces.some((workspace) => workspace !== "student");
      const account = site.identity.addAccount({ email: defaultEmail, workspaces, isStaff, hasSecondStep: isStaff });
      site.identity.signInAtOnce(context, account);
    });
  },
});

type Clicked = { readonly on: string; readonly at: number };

/** Runs in the page before its own code. It only listens, so it changes nothing about the test. */
function rememberClicks() {
  const clicks: Clicked[] = [];
  Object.assign(window, { clicksOfTest: clicks });
  const remember = ({ target }: Event) => clicks.push({ on: target instanceof Element ? `${target.tagName} "${target.textContent.slice(0, 40)}"` : "page", at: performance.now() });
  window.addEventListener("click", remember, { capture: true });
}

/** Whether the page still draws, and which clicks reached it. A page that stands still may not answer at all. */
async function stateOf(page: Page): Promise<string> {
  const look = page.evaluate(async () => {
    const from = performance.now();
    const drawn = await Promise.race([
      new Promise<string>((done) => requestAnimationFrame(() => done(`drew after ${Math.round(performance.now() - from)} ms`))),
      new Promise<string>((done) => setTimeout(() => done("DREW NOTHING for 2000 ms"), 2_000)),
    ]);
    const clicks = (window as unknown as { clicksOfTest?: Clicked[] }).clicksOfTest ?? [];
    return [drawn, document.visibilityState, ...clicks.slice(-5).map(({ on, at }) => `click on ${on} ${Math.round(from - at)} ms ago`)].join(", ");
  });
  const silent = new Promise<string>((done) => setTimeout(() => done("NO ANSWER for 4000 ms"), 4_000));
  return Promise.race([look.catch(() => "closed or changing"), silent]);
}

/** Remembers the requests of a test. The answer has all that still wait and the last ones, and how long each took. */
function watchRequests(context: BrowserContext): () => string[] {
  const seen = new Map<Request, { readonly from: number; end?: string }>();
  const since = (from: number) => `${Date.now() - from} ms`;
  const end = (request: Request, how: string) => {
    const entry = seen.get(request);
    if (entry) entry.end = `${how} after ${since(entry.from)}`;
  };
  context.on("request", (request) => seen.set(request, { from: Date.now() }));
  context.on("requestfinished", (request) => end(request, "finished"));
  context.on("requestfailed", (request) => end(request, `failed (${request.failure()?.errorText})`));
  return () =>
    [...seen].filter(([, { end }], place) => !end || place >= seen.size - 15).map(([request, { from, end }]) => `${request.method()} ${request.url()}: ${end ?? `STILL WAITING after ${since(from)}`}, started ${since(from)} ago`);
}

/** A page can arrive in parts, and `goto` ends before the last one. Every page has a title for its tab and a heading. */
async function expectShown(page: Page) {
  await expect(page).toHaveTitle(/./);
  await expect(page.locator("h1").first()).toBeVisible();
}

/** Checks the finished page, after any fade. */
export async function expectAccessible(page: Page) {
  await expectShown(page);
  await page.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** Nothing may be wider than the screen, which would make a phone scroll sideways. */
export async function expectFits(page: Page) {
  await expectShown(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
}

/** The browser's own question before the tab closes. It stays open afterwards. */
export async function expectAsksBeforeClosing(page: Page) {
  const question = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
}
