import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import { watchContext } from "./after-failure";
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
      const look = watchContext(context);
      const withoutWords: string[] = [];
      context.on("console", (message) => {
        if (message.text().includes("MISSING_MESSAGE")) withoutWords.push(message.text());
      });
      await provide();
      if (info.status !== info.expectedStatus) console.log([info.title, ...(await look())].join("\n  "));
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
