import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type BrowserContext, type Page, type Request } from "@playwright/test";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import { CommerceServer } from "./commerce-server";
import { defaultEmail } from "./identity-pages";
import { IdentityServer } from "./identity-server";

export const test = base.extend<{ site: CommerceServer; waiting: void; signedInAs: (...workspaces: SignedInWorkspace[]) => void }>({
  /** Also for a test that never asks for it, so that no test reaches the real server by accident. */
  site: [
    async ({ context }, provide) => {
      const site = new CommerceServer(new IdentityServer());
      await site.attach(context);
      await provide(site);
    },
    { auto: true },
  ],
  /** Says in the log what the browser was waiting for when a test failed. Everything here is made up. */
  waiting: [
    async ({ context }, provide, info) => {
      const requests = watchRequests(context);
      await provide();
      if (info.status !== info.expectedStatus) console.log([info.title, ...context.pages().map((page) => page.url()), ...requests()].join("\n  "));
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

/** Checks the finished page, after any fade. */
export async function expectAccessible(page: Page) {
  await page.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** Nothing may be wider than the screen, which would make a phone scroll sideways. */
export async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
}
