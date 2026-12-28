import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportKinds } from "../../src/contracts/operations";
import { staffWorkspaces } from "../../src/contracts/staff";
import { whoMayAsk } from "../support/who-may-ask";
import { allAddresses, Browser, errorOf, registerFully, startServer, type Address, type TestServer } from "./browser";
import { refusal } from "./publishing-people";
import { staffMember } from "./staff-people";

/** Nine kinds of people, and everything that the server can be asked. */
const people = ["visitor", "student", ...staffWorkspaces] as const;
type Person = (typeof people)[number];
let server: TestServer;
const browsers = {} as Record<Person, Browser>;

beforeAll(async () => {
  // With every part on, so that no request is refused only because its part is off.
  server = await startServer({ AI_ALLOWED: "true", AI_PROVIDER: "simulated", STAFF_HELP: "true", SUBSCRIPTIONS: "true", REFERRALS: "true" });
  browsers.visitor = new Browser();
  browsers.student = await registerFully(server, "who-student@example.invalid");
  for (const workspace of staffWorkspaces) browsers[workspace] = (await staffMember(server, `who-${workspace.toLowerCase()}@example.invalid`, workspace)).browser;
});
afterAll(() => server?.stop());

const atTheDoor = new Set(["UNAUTHENTICATED", "FORBIDDEN", "ACTION_FORBIDDEN"]);
/** Asks for a record that does not exist, with an empty form. Whoever is refused at the door never gets as far as either. */
async function getsIn(person: Person, address: Address): Promise<boolean> {
  const response = await browsers[person].send(address, address.startsWith("GET") ? undefined : {}, { id: crypto.randomUUID() });
  if (response.ok) return true;
  const { code } = await errorOf(response);
  expect(code, `${address} for ${person}`).not.toBe("INTERNAL");
  return !atTheDoor.has(code);
}

describe("who may do what", () => {
  // Signing in and out is for everybody, and has its own tests.
  const asked = allAddresses.filter((address) => !address.includes(" /auth/"));

  it("has an answer for every request", () => {
    expect(whoMayAsk.flatMap(({ addresses }) => addresses).sort()).toEqual([...asked].sort());
  });

  it.each(whoMayAsk.map(({ who, addresses }) => [who || "nobody without a signature", addresses, who] as const))("%s", async (_, addresses, who) => {
    const found: Record<string, string> = {};
    for (const address of addresses) {
      const answers = await Promise.all(people.map(async (person) => ((await getsIn(person, address as Address)) ? person : null)));
      found[address] = answers.filter(Boolean).join(" ");
    }
    expect(found).toEqual(Object.fromEntries(addresses.map((address) => [address, who])));
  }, 120_000);

  it("refuses staff who may not take part in the community, also with a form that is right", async () => {
    const thread = { id: crypto.randomUUID(), boardId: crypto.randomUUID(), title: "Made up title", body: "Made up words", tags: [] };
    for (const person of people.filter((each) => !["visitor", "student", "tutor"].includes(each))) {
      expect(await refusal(browsers[person].send("POST /community/threads", thread)), person).toMatch(/FORBIDDEN|NOT_FOUND/);
      expect(await refusal(browsers[person].send("PUT /community/profile", { name: "Made Up" })), person).toMatch(/FORBIDDEN|VALIDATION_FAILED/);
    }
  });

  it("gives each kind of staff only their own files of figures", async () => {
    const found = await Promise.all(exportKinds.map(async (kind) => {
      const answers = await Promise.all(people.map(async (person) => {
        const response = await browsers[person].send("POST /exports", { kind, from: "2026-12-01", to: "2026-12-02", courseId: null, reason: "Made up" });
        if (response.ok) return person;
        const { code } = await errorOf(response);
        expect(atTheDoor, `${kind} for ${person}`).toContain(code);
        return null;
      }));
      return [kind, answers.filter(Boolean).join(" ")];
    }));
    expect(Object.fromEntries(found)).toEqual({
      learners: "admin support", enrolments: "admin", orders: "admin finance", ledger: "finance", settlements: "finance", earnings: "finance", supportReport: "admin support", analytics: "admin marketing support", auditLog: "admin",
    });
  });
});
