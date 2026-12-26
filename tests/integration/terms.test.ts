import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { accountResponseSchema } from "../../src/contracts/account";
import { availabilityResponseSchema } from "../../src/contracts/auth";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { contentHistoryResponseSchema, contentListSchema } from "../../src/contracts/publishing";
import { publicPageSchema } from "../../src/contracts/site-content";
import { contentDrafts } from "../support/catalogue-examples";
import { waitForCode } from "../support/simulated-messages";
import { viewerResponseSchema } from "../../src/contracts/viewer";
import { Browser, password, registerFully, registration, restartWith, signInAgain, startServer, type TestServer } from "./browser";
import { actOnItem, read, readItem, refreshProof, refusal, saveItem, sendItemAction, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

type LegalPage = "terms" | "privacy";
const draft = "draft-2026-12-26";
const visitor = new Browser();
let server: TestServer;
let admin: Staff;
let people = 0;
const newEmail = () => `person-${++people}@example.invalid`;

beforeAll(async () => {
  server = await startServer();
  admin = await staffMember(server, "admin@example.invalid", "admin");
}, 60_000);
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const pageItem = async (key: LegalPage) => {
  const { items } = await read(contentListSchema, admin.browser, "GET /site-content/[kind]", undefined, { parts: { kind: "pages" }, query: "?limit=100" });
  return items.find(({ pageKey }) => pageKey === key)!;
};
const save = async (key: LegalPage, words = "Made-up text") =>
  saveItem(admin, "pages", await pageItem(key), { ...contentDrafts.pages, key, title: { en: words, "zh-HK": `測試 ${words}` } });
const publish = async (key: LegalPage, publishAt: string | null = null) => actOnItem(admin, "pages", await save(key), "publish", { publishAt });
const current = async () => (await read(availabilityResponseSchema, visitor, "GET /auth/availability")).currentTerms;
const page = (key: LegalPage, locale = "en") =>
  read(publicPageSchema, visitor, "GET /pages/[key]", undefined, { parts: { key }, query: `?locale=${locale}` });

describe("before anything is published", () => {
  it("the draft is accepted, so that the first Super admin can sign in and publish", async () => {
    expect(await current()).toEqual({ terms: draft, privacy: draft });
    expect(await admin.browser.viewer()).toMatchObject({ nextStep: null, workspaces: ["admin"] });
  });

  it("publishing one page leaves the other one's draft", async () => {
    const terms = await publish("terms");
    expect(await current()).toEqual({ terms: String(terms.live!.number), privacy: draft });
    const privacy = await publish("privacy");
    expect(await current()).toEqual({ terms: String(terms.live!.number), privacy: String(privacy.live!.number) });
  });
});

describe("a published version", () => {
  it("is the same number on the page, in both languages, in its history and at sign-up", async () => {
    const { id } = await publish("terms");
    const { terms } = await current();
    for (const locale of ["en", "zh-HK"]) expect((await page("terms", locale)).version).toBe(Number(terms));
    const { items } = await read(contentHistoryResponseSchema, admin.browser, "GET /site-content/[kind]/[id]/history", undefined, {
      parts: { kind: "pages", id },
    });
    expect(items[0]!.number).toBe(Number(terms));
  });

  it("is saved with the person who accepts it", async () => {
    const acceptedTerms = await current();
    const person = await registerFully(server, newEmail(), { acceptedTerms });
    expect(await person.viewer()).toMatchObject({ nextStep: null });
    const account = await read(accountResponseSchema, person, "GET /account");
    expect(account.acceptedTerms).toMatchObject(acceptedTerms);
  });

  it.each(["terms", "privacy"] as const)("of the %s replaces the last one, which nobody can accept any more", async (key) => {
    const old = await current();
    await publish(key);
    const now = await current();
    expect(Number(now[key])).toBe(Number(old[key]) + 1);
    expect(await refusal(visitor.send("POST /auth/register", registration(newEmail(), { acceptedTerms: old })))).toBe("CONFLICT");
    for (const drafts of [{ terms: draft, privacy: draft }, { ...now, [key]: draft }]) {
      expect(await refusal(visitor.send("POST /auth/register", registration(newEmail(), { acceptedTerms: drafts })))).toBe("CONFLICT");
    }
  });

  it("asks someone who had not typed their code yet as their next step, with their account made", async () => {
    const email = newEmail();
    const browser = new Browser();
    const old = await current();
    const { challengeId } = codeChallengeSchema.parse(
      await (await browser.send("POST /auth/register", registration(email, { acceptedTerms: old }))).json(),
    );
    const code = await waitForCode(server.messages, email);
    await publish("privacy");
    expect(await browser.viewer("POST /auth/register/confirm", { challengeId, code })).toMatchObject({ nextStep: "acceptTerms", workspaces: [] });
    expect(await refusal(browser.send("GET /account"))).toBe("PROFILE_INCOMPLETE");
    expect(await refusal(browser.send("POST /account/terms", old))).toBe("CONFLICT");
    // They typed their details a moment ago, so nothing else is left.
    expect(await browser.viewer("POST /account/terms", await current())).toMatchObject({ nextStep: null, workspaces: ["student"] });
    const versions = await server.sql("select kind, version from app.consents join identity.users u on u.id = person_id where email = $1 and kind <> 'marketing' order by app.consents.id", [email]);
    const now = await current();
    expect(versions).toEqual([
      { kind: "terms", version: old.terms },
      { kind: "privacy", version: old.privacy },
      { kind: "terms", version: now.terms },
      { kind: "privacy", version: now.privacy },
    ]);
  });

  it("asks everyone else at their next sign-in, never during a session", async () => {
    const email = newEmail();
    const person = await registerFully(server, email, { acceptedTerms: await current() });
    await publish("terms");
    expect(await person.viewer()).toMatchObject({ nextStep: null, workspaces: ["student"] });
    const again = new Browser();
    expect(await again.viewer("POST /auth/sign-in", { email, password })).toMatchObject({ nextStep: "acceptTerms" });
    const terms = await current();
    // Twice, because the first reply may have been lost.
    for (let n = 0; n < 2; n++) expect(await again.viewer("POST /account/terms", terms)).toMatchObject({ nextStep: null });
    expect(await (await signInAgain(email)).viewer()).toMatchObject({ nextStep: null });
  });

  it("published while people accept lets in only who accepted before it, and asks them at their next sign-in", async () => {
    const emails = Array.from({ length: 4 }, newEmail);
    const old = await current();
    for (const email of emails) await registerFully(server, email, { acceptedTerms: old });
    await publish("terms");
    const before = await current();
    const browsers = await Promise.all(
      emails.map(async (email) => {
        const browser = new Browser();
        await browser.viewer("POST /auth/sign-in", { email, password });
        return browser;
      }),
    );
    const next = await save("terms");
    const [published, ...replies] = await Promise.all([
      sendItemAction(admin, "pages", next, "publish"),
      ...browsers.map((browser) => browser.send("POST /account/terms", before)),
    ]);
    expect(published.status).toBe(200);
    for (const reply of replies) expect([200, 409]).toContain(reply.status);
    const now = await current();
    expect(Number(now.terms)).toBe(Number(before.terms) + 1);
    for (const [index, reply] of replies.entries()) {
      const isIn = reply.status === 200 && viewerResponseSchema.parse(await reply.json()).viewer?.nextStep === null;
      let browser = browsers[index]!;
      // Their last step was done just before the publication, so this session is not interrupted.
      if (isIn) {
        expect(await browser.viewer()).toMatchObject({ nextStep: null });
        browser = await signInAgain(emails[index]!);
      }
      expect(await browser.viewer()).toMatchObject({ nextStep: "acceptTerms" });
      expect(await browser.viewer("POST /account/terms", now)).toMatchObject({ nextStep: null });
    }
  });
});

describe("a scheduled version", () => {
  it("changes the page and the version to accept together, at its time", async () => {
    const before = await current();
    const { id, working } = await publish("privacy", "2099-01-01T00:00:00Z");
    expect(working).toMatchObject({ state: "scheduled" });
    expect(await current()).toEqual(before);
    expect((await page("privacy")).version).toBe(Number(before.privacy));
    await server.sql("update app.content_versions set public_from = now() where item_id = $1 and public_from > now()", [id]);
    expect(await current()).toEqual({ ...before, privacy: String(Number(before.privacy) + 1) });
    expect((await page("privacy")).version).toBe(Number(before.privacy) + 1);
  });
});

describe.each(["terms", "privacy"] as const)("the %s page", (key) => {
  it("is never withdrawn, also when a newer version waits for its time", async () => {
    const published = await publish(key);
    expect(published.actions).toEqual(["restore"]);
    expect(await refusal(sendItemAction(admin, "pages", published, "withdraw"))).toBe("ACTION_FORBIDDEN");
    const scheduled = await publish(key, "2099-01-01T00:00:00Z");
    expect(scheduled.actions).not.toContain("withdraw");
    expect(await refusal(sendItemAction(admin, "pages", scheduled, "withdraw"))).toBe("ACTION_FORBIDDEN");
    expect(await readItem(admin, "pages", published.id)).toMatchObject({ live: { state: "published" }, working: { state: "scheduled" } });
    // Editing it takes it off the schedule.
    expect(await save(key)).toMatchObject({ working: { state: "draft" } });
  });

  it("restores an earlier text as a draft, and publishing that is a new version", async () => {
    const first = await actOnItem(admin, "pages", await save(key, "First"), "publish");
    const second = await actOnItem(admin, "pages", await save(key, "Second"), "publish");
    const restored = await actOnItem(admin, "pages", second, "restore", { number: first.live!.number });
    expect((await current())[key]).toBe(String(second.live!.number));
    const again = await actOnItem(admin, "pages", restored, "publish");
    expect(again.live!.number).toBe(second.live!.number + 1);
    expect(await page(key)).toMatchObject({ title: "First", version: second.live!.number + 1 });
    expect((await current())[key]).toBe(String(second.live!.number + 1));
  });
});

describe("a server that cannot read the versions", () => {
  it.each([
    ["no database", () => ""],
    ["one that does not answer", () => server.database.signIn.href.replace(/:\d+\//, ":1/")],
  ])("%s: says so, and never offers the draft", async (_, address) => {
    restartWith({ AUTH_DATABASE_URL: address() });
    try {
      expect(await refusal(visitor.send("GET /auth/availability"))).toBe("PROVIDER_UNAVAILABLE");
      expect(await refusal(visitor.send("POST /auth/register", registration(newEmail())))).toBe("PROVIDER_UNAVAILABLE");
    } finally {
      restartWith({ AUTH_DATABASE_URL: server.database.signIn.href });
    }
  });
});
