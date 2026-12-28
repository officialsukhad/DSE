import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { notificationSchema } from "../../../src/contracts/commerce";
import { offerOptionsSchema } from "../../../src/contracts/finance";
import * as groups from "../../../src/contracts/group-orders";
import * as launch from "../../../src/contracts/launch";
import * as migration from "../../../src/contracts/migration";
import * as monitoring from "../../../src/contracts/monitoring";
import * as examples from "../../support/launch-examples";

const { launchIds: ids } = examples;
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("the shared examples of S14 to S17", () => {
  const replies = [
    [migration.migrationSchema, examples.exampleMigration],
    [migration.migrationProductSchema, examples.exampleProduct],
    [migration.migrationProductSchema, examples.exampleWaitingProduct],
    [migration.migrationBatchSchema, examples.exampleBatch],
    [migration.migrationOrderSchema, examples.exampleFormerOrder],
    [migration.migrationOrderSchema, examples.exampleParentOrder],
    [migration.migrationComparisonSchema, examples.exampleMigrationComparison],
    [migration.reversalSchema, examples.exampleReversal],
    [migration.formerPurchaseSchema, examples.exampleFormerPurchase],
    [monitoring.siteHealthSchema, examples.exampleHealth],
    [monitoring.alertSchema, examples.exampleAlert],
    [monitoring.alertRecipientsSchema, examples.exampleRecipients],
    [monitoring.drillSchema, examples.exampleDrill],
    [launch.launchChecksResponseSchema, { items: examples.exampleChecks }],
    [launch.launchSchema, examples.exampleLaunch],
    [launch.launchIssueSchema, examples.exampleIssue],
    [launch.pilotLearnerSchema, examples.examplePilotLearner],
    [launch.releaseSchema, examples.exampleRelease],
    [launch.releaseRecordSchema, examples.exampleReleaseRecord],
    [groups.placeQuoteSchema, examples.exampleQuote],
    [groups.giftSchema, examples.exampleGift],
    [groups.courseInvitationSchema, examples.exampleInvitation],
    [groups.courseGroupSchema, examples.exampleGroup],
    [groups.groupMemberSchema, examples.exampleMember],
    [groups.managedGroupSchema, examples.exampleLicence],
  ] as const;

  it.each(replies.map(([schema, example], i) => ({ i, schema, example })))("example $i is a valid reply, and is not changed by checking it", ({ schema, example }) => {
    expect(schema.parse(example)).toEqual(example);
  });
});

describe("moving from Shopify", () => {
  const { exampleBatch: batch, exampleMigrationComparison: comparison, exampleProduct: product } = examples;

  it("refuses a batch whose outcomes do not add up to its orders", () => {
    expect(accepts(migration.migrationBatchSchema, { ...batch, counts: { ...batch.counts, ready: 2 } })).toBe(false);
  });

  it("refuses a comparison that says it balances and does not", () => {
    expect(accepts(migration.migrationComparisonSchema, { ...comparison, isBalanced: true })).toBe(false);
    const equal = comparison.sums.map((sum) => ({ ...sum, here: sum.source, difference: 0 }));
    expect(accepts(migration.migrationComparisonSchema, { ...comparison, sums: equal, problems: [], isBalanced: true })).toBe(true);
    expect(accepts(migration.migrationComparisonSchema, { ...comparison, sums: [{ ...equal[1], difference: 5 }], problems: [], isBalanced: false })).toBe(false);
  });

  it("refuses money without its currency, so that two currencies are never added", () => {
    const paid = comparison.sums[1]!;
    expect(accepts(migration.migrationComparisonSchema, { ...comparison, sums: [{ ...paid, currency: null }] })).toBe(false);
  });

  it("refuses a matched product without a course, or without its access", () => {
    expect(accepts(migration.migrationProductSchema, { ...product, course: null })).toBe(false);
    expect(accepts(migration.migrationProductSchema, { ...product, access: null })).toBe(false);
    expect(accepts(migration.matchProductRequestSchema, { state: "matched", version: 1, courseId: product.course!.id })).toBe(false);
  });

  it("has no place for an address, a phone number or the words of a note", () => {
    for (const extra of [{ phone: "+85200000000" }, { address: "Example Road" }, { note: "For my child" }]) {
      expect(accepts(migration.migrationOrderSchema, { ...examples.exampleFormerOrder, ...extra })).toBe(false);
    }
    expect(migration.migrationReportColumns.filter((column) => /mail|name|buyer/.test(column))).toEqual([]);
  });

  it("does not tell the student who paid, or how much", () => {
    for (const extra of [{ buyer: "p•••@example.test" }, { paidCents: 63_000 }]) {
      expect(accepts(migration.formerPurchaseSchema, { ...examples.exampleFormerPurchase, ...extra })).toBe(false);
    }
  });

  it("knows each thing to look at once", () => {
    expect(new Set(migration.orderExceptions).size).toBe(migration.stoppingExceptions.length + migration.tellingExceptions.length);
  });

  it("needs the hash of what was looked at", () => {
    expect(accepts(migration.importBatchRequestSchema, { version: 1, hash: batch.hash })).toBe(true);
    expect(accepts(migration.importBatchRequestSchema, { version: 1 })).toBe(false);
  });
});

describe("the health of the site", () => {
  const health = examples.exampleHealth;
  const one = (change: object) => ({ ...health, measures: health.measures.map((measure, i) => (i === 0 ? { ...measure, ...change } : measure)) });

  it("never shows a missing figure as good, or one at its limit as good", () => {
    expect(accepts(monitoring.siteHealthSchema, one({ value: null, state: "good" }))).toBe(false);
    expect(accepts(monitoring.siteHealthSchema, one({ value: 500, limit: 500, state: "good" }))).toBe(false);
    expect(accepts(monitoring.siteHealthSchema, one({ value: 499, limit: 500, state: "good" }))).toBe(true);
  });

  it("always has every figure once", () => {
    expect(accepts(monitoring.siteHealthSchema, { ...health, measures: health.measures.slice(1) })).toBe(false);
    expect(accepts(monitoring.siteHealthSchema, { ...health, measures: [...health.measures.slice(1), health.measures[1]] })).toBe(false);
  });

  const { kind, ranOn, hasPassed, minutesToReturn, minutesOfLoss, learners, note } = examples.exampleDrill;
  const restore = { kind, ranOn, hasPassed, minutesToReturn, minutesOfLoss, learners, note };
  it("refuses a rehearsal that passed and missed the goal", () => {
    expect(accepts(monitoring.addDrillRequestSchema, restore)).toBe(true);
    expect(accepts(monitoring.addDrillRequestSchema, { ...restore, minutesToReturn: 241 })).toBe(false);
    expect(accepts(monitoring.addDrillRequestSchema, { ...restore, minutesToReturn: 241, hasPassed: false })).toBe(true);
    expect(accepts(monitoring.addDrillRequestSchema, { ...restore, minutesOfLoss: 61 })).toBe(false);
    const load = { ...restore, kind: "load", minutesToReturn: null, minutesOfLoss: null };
    expect([49, 50].map((people) => accepts(monitoring.addDrillRequestSchema, { ...load, learners: people }))).toEqual([false, true]);
  });

  it("always tells at least one person", () => {
    const save = (toldIds: string[]) => accepts(monitoring.alertRecipientsRequestSchema, { version: 1, toldIds, reason: "Example" });
    expect([save([]), save([ids.alert]), save([ids.alert, ids.alert])]).toEqual([false, true, false]);
  });
});

describe("the launch", () => {
  it("goes one stage at a time", () => {
    expect(accepts(launch.launchSchema, { ...examples.exampleLaunch, next: "open" })).toBe(false);
    expect(accepts(launch.launchSchema, { ...examples.exampleLaunch, stage: "open", next: null })).toBe(true);
  });

  it("needs proof for each check, and cannot save one as not tried", () => {
    expect(accepts(launch.saveCheckRequestSchema, { version: 0, state: "passed", evidence: "Tried it." })).toBe(true);
    expect(accepts(launch.saveCheckRequestSchema, { version: 0, state: "passed", evidence: " " })).toBe(false);
    expect(accepts(launch.saveCheckRequestSchema, { version: 0, state: "notYet", evidence: "Tried it." })).toBe(false);
  });

  it("cannot accept a blocking fault", () => {
    const save = (severity: string, state: string) => accepts(launch.saveIssueRequestSchema, { version: 1, severity, state, note: "Example" });
    expect([save("blocking", "accepted"), save("minor", "accepted"), save("blocking", "checked")]).toEqual([false, true, true]);
  });

  it("has every journey of the brief but the one of live classes", () => {
    const journeys = Array.from({ length: 12 }, (_, i) => `W${String(i + 1).padStart(2, "0")}`).filter((key) => key !== "W10");
    expect(launch.launchCheckKeys.filter((key) => /^W\d/.test(key))).toEqual(journeys);
  });

  it("looks at each release once at each point", () => {
    expect(accepts(launch.releaseSchema, { ...examples.exampleRelease, dueReview: "first15Minutes" })).toBe(false);
    expect(accepts(launch.releaseSchema, { ...examples.exampleRelease, wasAutomatic: true })).toBe(false);
  });
});

describe("gifts and groups", () => {
  it("refuses a total that is not the price of every place", () => {
    expect(accepts(groups.placeQuoteSchema, { ...examples.exampleQuote, totalCents: 60_000 })).toBe(false);
  });

  it("needs a yes to the terms", () => {
    const give = (agreesToTerms: boolean) => accepts(groups.addGiftRequestSchema, { quote: "example", courseId: ids.gift, email: "friend@example.test", message: null, agreesToTerms });
    expect([give(true), give(false)]).toEqual([true, false]);
  });

  it("refuses more members than places, and the same email twice", () => {
    expect(accepts(groups.courseGroupSchema, { ...examples.exampleGroup, used: 6 })).toBe(false);
    expect(accepts(groups.inviteMembersRequestSchema, { version: 1, emails: ["a@example.test", "A@example.test"] })).toBe(false);
  });

  it("cannot take back a gift that was accepted", () => {
    expect(accepts(groups.giftSchema, { ...examples.exampleGift, state: "accepted" })).toBe(false);
    expect(accepts(groups.giftSchema, { ...examples.exampleGift, state: "accepted", canCancel: false })).toBe(true);
  });

  it("does not tell the giver how the other person learns", () => {
    expect(accepts(groups.giftSchema, { ...examples.exampleGift, lastWatchedAt: "2027-02-02T02:00:00.000Z" })).toBe(false);
    expect(accepts(groups.groupMemberSchema, { ...examples.exampleMember, progress: 10 })).toBe(false);
  });

  it("takes the amount of each course from the agreement with a school", () => {
    const licence = { name: "Example School", courses: [{ courseId: ids.gift, cents: 100 }], places: 40, startsOn: "2027-03-01", endsOn: "2027-08-31", agreement: "EX-1", contactEmail: "teacher@example.test", reason: "Signed" };
    expect(accepts(groups.addLicenceRequestSchema, licence)).toBe(true);
    expect(accepts(groups.addLicenceRequestSchema, { ...licence, courses: [...licence.courses, ...licence.courses] })).toBe(false);
    expect(accepts(groups.addLicenceRequestSchema, { ...licence, endsOn: "2027-02-01" })).toBe(false);
  });

  it("is off for a server that does not know it yet", () => {
    expect(offerOptionsSchema.parse({ subscriptions: false, referrals: false }).gifts).toBeUndefined();
  });
});

describe("the new notifications", () => {
  it.each([
    { kind: "courseWaiting", from: "former" },
    { kind: "giftAnswered", answer: "declined", title: "Example" },
    { kind: "subscriptionEnded", reason: "paused", title: "Example" },
  ])("has $kind", (notice) => {
    expect(accepts(notificationSchema, { id: ids.gift, at: "2027-02-01T02:00:00.000Z", isRead: false, notice })).toBe(true);
  });
});

describe("the agreement", () => {
  const agreement = readFileSync(join(process.cwd(), "docs/contracts/s14-s17-launch.md"), "utf8");
  const files = ["migration", "monitoring", "launch", "group-orders"];

  it("names each new file of formats, and each is there", () => {
    const present = readdirSync(join(process.cwd(), "src/contracts"));
    expect(files.filter((file) => !present.includes(`${file}.ts`) || !agreement.includes(`\`${file}.ts\``))).toEqual([]);
  });

  it("lists every request that the formats mention", () => {
    const listed = agreement.replaceAll(/\{\w+\}/g, "{}");
    const mentioned = files.flatMap((file) => [
      ...readFileSync(join(process.cwd(), `src/contracts/${file}.ts`), "utf8").matchAll(/`((?:GET|POST|PUT|DELETE) \/[^`?]+)/g),
    ].map((match) => match[1]!.replaceAll(/\{\w+\}/g, "{}")));
    expect(mentioned.length).toBeGreaterThan(40);
    expect([...new Set(mentioned)].filter((request) => !listed.includes(`\`${request}\``))).toEqual([]);
  });

  it("gives each figure and each check that is no journey its own line", () => {
    const named = [...monitoring.measureKeys, ...launch.launchCheckKeys.filter((key) => !/^W\d/.test(key))];
    expect(named.filter((key) => !agreement.includes(`\`${key}\``))).toEqual([]);
  });
});
