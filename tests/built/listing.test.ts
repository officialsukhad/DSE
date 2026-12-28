import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { migrate } from "../../scripts/db/migrate";
import { createTestDatabase, type TestDatabase } from "../integration/test-database";
import { startEncryptedDatabase } from "./encrypted-database";
import { onlineSettings, setStage } from "./online";
import { loginsOf, startSite, type Site } from "./site";

/** What search engines hear about the site, at each stage of the launch. */
const stayAway = "noindex, nofollow";
const pages = [["built in advance", "/en"], ["built in advance, in Chinese", "/zh-HK"], ["made for each visit", "/zh-HK/courses"], ["for signing in", "/en/sign-in"], ["of a workspace", "/en/student"], ["that is missing", "/en/nothing-here"]] as const;

// Each test starts one server or two, which takes long on a busy computer.
vi.setConfig({ testTimeout: 120_000 });

let database: TestDatabase;
let door: Awaited<ReturnType<typeof startEncryptedDatabase>>;
let site: Site | undefined;

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.migration);
  door = await startEncryptedDatabase(database.runtime);
});
afterEach(async () => {
  await site?.stop();
  site = undefined;
});
afterAll(async () => {
  await door?.stop();
  await database?.remove();
});

const startOnline = async (environment: "staging" | "production") => {
  site = await startSite(3114, { ...onlineSettings(environment, database, door), NODE_EXTRA_CA_CERTS: door.certificate }, { waitFor: "/en" });
};
const heard = async (path: string) => (await fetch(`${site!.address}${path}`)).headers.get("X-Robots-Tag");
/** Each page twice, because the second answer can be a kept one. */
const heardOnPages = async () => {
  const answers: Record<string, string | null> = {};
  for (const [name, path] of pages) answers[name] = await heard(path);
  for (const [name, path] of pages) expect(await heard(path), name).toBe(answers[name]);
  return answers;
};
/** On a busy computer the first look at the stage can take too long. The site then stays away, and looks again after 10 seconds. */
const untilListed = () => expect.poll(() => heard("/en"), { timeout: 60_000, interval: 500 }).toBe("all");
const everyPage = (answer: string) => Object.fromEntries(pages.map(([name]) => [name, answer]));

describe("search engines are told to stay away from every page", () => {
  it.each(["building", "pilot"])("in production at the stage %s", async (stage) => {
    await setStage(database, stage);
    await startOnline("production");
    expect(await heardOnPages()).toEqual(everyPage(stayAway));
  });

  it("in production when the stage cannot be read", async () => {
    await setStage(database, "open");
    door.setWorking(false);
    await startOnline("production");
    expect(await heardOnPages()).toEqual(everyPage(stayAway));
    door.setWorking(true);
    expect(site!.output()).toContain("launch.stageUnknown");
  });

  it("outside production, also at the stage open", async () => {
    await setStage(database, "open");
    await startOnline("staging");
    expect(await heardOnPages()).toEqual(everyPage(stayAway));
    await site!.stop();
    site = await startSite(3114, loginsOf(database));
    expect(await heardOnPages()).toEqual(everyPage(stayAway));
  });
});

describe("in production at the stage open", () => {
  it.each([["", false], [", also while sales are paused", true]])("they may list the site%s", async (_, isPaused) => {
    await setStage(database, "open", isPaused);
    await startOnline("production");
    await untilListed();
    expect(await heardOnPages()).toEqual(everyPage("all"));
  });

  it("they still stay away from private pages and from what is no page", async () => {
    await setStage(database, "open");
    await startOnline("production");
    await untilListed();
    for (const path of ["/en/sign-in", "/en/student", "/en/checkout"]) expect(await (await fetch(`${site!.address}${path}`)).text(), path).toMatch(/<meta name="robots" content="noindex, nofollow"\/?>/);
    expect(await heard("/api/v1/health")).toBe(stayAway);
  });
});

it("no robots.txt hides that answer from them", async () => {
  site = await startSite(3114, loginsOf(database));
  const response = await fetch(`${site.address}/robots.txt`);
  if (response.ok) expect(await response.text()).not.toMatch(/^\s*disallow:\s*\S/im);
  else expect(response.status).toBe(404);
});
