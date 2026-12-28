import type { CourseGroup, CourseInvitation, Gift, GroupMember, ManagedGroup, PlaceQuote } from "../../src/contracts/group-orders";
import { launchCheckKeys, switchKeys, type Launch, type LaunchCheck, type LaunchIssue, type PilotLearner, type Release, type ReleaseRecord } from "../../src/contracts/launch";
import type { ComparisonProblem, FormerPurchase, Migration, MigrationBatch, MigrationComparison, MigrationOrder, MigrationProduct, Reversal } from "../../src/contracts/migration";
import { measureKeys, measures, type Alert, type AlertRecipients, type Drill, type Measure, type SiteHealth } from "../../src/contracts/monitoring";
import { exampleIds } from "./catalogue-examples";
import { operationsIds } from "./operations-examples";

/**
 * Made-up orders of a former shop, figures, checks, gifts and groups that both sides test with, for S14 to S17.
 * The shop, its orders and every person are invented. Tests must not change them.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const launchIds = {
  product: uuid(1201),
  secondProduct: uuid(1202),
  batch: uuid(1203),
  formerOrder: uuid(1204),
  parentOrder: uuid(1205),
  comparisonProblem: uuid(1206),
  formerPurchase: uuid(1207),
  file: uuid(1208),
  alert: uuid(1301),
  drill: uuid(1302),
  rollbackDrill: uuid(1303),
  issue: uuid(1401),
  release: uuid(1402),
  gift: uuid(1501),
  invitation: uuid(1502),
  group: uuid(1503),
  member: uuid(1504),
  licence: uuid(1505),
};
const ids = launchIds;
const at = "2027-02-01T02:00:00.000Z";
const later = "2027-02-01T03:00:00.000Z";
const day = "2027-02-01";
const title = { en: "Example title", "zh-HK": "示例標題" };
const course = { id: exampleIds.algebra, title };
const sha = "a".repeat(40);
const nobody = Object.fromEntries(["ready", "needsDecision", "duplicate", "leftOut", "rejected", "imported", "failed", "reversed", "kept"].map((key) => [key, 0])) as MigrationBatch["counts"];

// ---- S14 ----

export const exampleMigration: Migration = {
  version: 1,
  store: "example-shop.myshopify.com",
  connection: "off",
  isRehearsal: true,
  cutoffAt: at,
  products: { waiting: 1, matched: 1, ignored: 0 },
  invitationDays: 30,
};
export const exampleProduct: MigrationProduct = {
  id: ids.product,
  version: 2,
  productId: "7000000000001",
  variantId: "41000000000001",
  sku: "ALG-S6",
  title: "Algebra for S6",
  variant: null,
  orders: 2,
  state: "matched",
  course,
  access: { start: "orderPaid", days: 365 },
  decidedBy: "Test Admin",
  canChange: true,
};
export const exampleWaitingProduct: MigrationProduct = {
  ...exampleProduct,
  id: ids.secondProduct,
  version: 1,
  productId: null,
  variantId: null,
  sku: null,
  title: "Algebra notes",
  orders: 1,
  state: "waiting",
  course: null,
  access: null,
  decidedBy: null,
};
/** Four orders: one is ready, a parent bought one, one is there twice, and one row cannot be read. */
export const exampleBatch: MigrationBatch = {
  id: ids.batch,
  version: 1,
  reference: "M-0001",
  source: "file",
  fileName: "orders_export.csv",
  hash: "0123456789abcdef".repeat(4),
  state: "checked",
  found: { rows: 5, orders: 4, buyers: 2, products: 2, refunds: 1, withoutEmail: 0, withNote: 1 },
  counts: { ...nobody, ready: 1, needsDecision: 1, duplicate: 1, rejected: 1 },
  totals: [{ currency: "HKD", orders: 3, paidCents: 189_000, refundedCents: 10_000 }],
  progress: { done: 0, total: 1 },
  createdAt: at,
  createdBy: "Test Admin",
  importedAt: null,
  openedAt: null,
  actions: ["recheck", "import"],
};
export const exampleFormerOrder: MigrationOrder = {
  id: ids.formerOrder,
  version: 1,
  sourceNumber: "#1001",
  paidAt: "2026-10-05T04:00:00.000Z",
  payment: "partlyRefunded",
  currency: "HKD",
  paidCents: 63_000,
  refundedCents: 10_000,
  buyer: "s•••@example.test",
  lines: [{ title: "Algebra for S6", quantity: 1, course: title, endsAt: "2027-10-05T04:00:00.000Z" }],
  outcome: "ready",
  exceptions: ["partlyRefunded"],
  rows: [2],
  decision: null,
  reason: null,
  decidedBy: null,
  learner: { id: null, label: "s•••@example.test" },
  acceptance: "notAsked",
  choices: ["buyer", "learner", "invite", "recordOnly", "leaveOut"],
};
export const exampleParentOrder: MigrationOrder = {
  ...exampleFormerOrder,
  id: ids.parentOrder,
  sourceNumber: "#1002",
  payment: "paid",
  refundedCents: 0,
  buyer: "p•••@example.test",
  outcome: "needsDecision",
  exceptions: ["buyerNotLearner"],
  rows: [3, 4],
  learner: null,
};
export const exampleComparisonProblem: ComparisonProblem = {
  id: ids.comparisonProblem,
  why: "accessDiffers",
  sourceNumber: "#1001",
  source: "2027-10-05",
  here: "2027-10-06",
  explanation: null,
};
export const exampleMigrationComparison: MigrationComparison = {
  at,
  isBalanced: false,
  sums: [
    { what: "orders", currency: "HKD", source: 1, here: 1, difference: 0 },
    { what: "paid", currency: "HKD", source: 63_000, here: 63_000, difference: 0 },
    { what: "refunded", currency: "HKD", source: 10_000, here: 10_000, difference: 0 },
    { what: "access", currency: null, source: 1, here: 1, difference: 0 },
    { what: "accessDays", currency: null, source: 365, here: 366, difference: 1 },
  ],
  problems: [exampleComparisonProblem],
};
export const exampleReversal: Reversal = { orders: 1, access: 1, invitations: 0, kept: [{ sourceNumber: "#1001", why: "extendedHere" }] };
export const exampleFormerPurchase: FormerPurchase = {
  id: ids.formerPurchase,
  version: 1,
  state: "waiting",
  courses: [{ id: exampleIds.algebra, title, access: { kind: "until", endsAt: "2027-10-05T04:00:00.000Z" } }],
  answerBy: "2027-03-03T02:00:00.000Z",
};

// ---- S15 ----

const measure = (key: Measure["key"]): Measure => ({ key, version: 1, value: 0, limit: measures[key].limit, state: "good", highest: 0, measuredAt: at });
export const exampleHealth: SiteHealth = {
  at,
  release: sha,
  measures: measureKeys.map((key) =>
    key === "readTime"
      ? { ...measure(key), value: 620, highest: 640, state: "over" }
      : key === "videoErrors"
        ? { ...measure(key), value: null, highest: null, state: "unknown", measuredAt: null }
        : measure(key),
  ),
};
export const exampleAlert: Alert = {
  id: ids.alert,
  version: 1,
  measure: "readTime",
  isDrill: false,
  state: "open",
  value: 620,
  limit: 500,
  startedAt: at,
  endedAt: null,
  toldCount: 2,
  seenBy: null,
  seenAt: null,
  note: null,
  actions: ["see", "close"],
};
export const exampleRecipients: AlertRecipients = {
  version: 1,
  people: [
    { id: operationsIds.staff, name: "Test Admin", isTold: true },
    { id: operationsIds.tutor, name: "Second Admin", isTold: true },
  ],
};
export const exampleDrill: Drill = {
  id: ids.drill,
  kind: "restore",
  ranOn: day,
  hasPassed: true,
  minutesToReturn: 95,
  minutesOfLoss: 12,
  learners: null,
  note: "Restored to a separate database. Counts, access and three files were the same.",
  release: sha,
  byName: "Test Admin",
  createdAt: at,
};
const rollbackDrill: Drill = { ...exampleDrill, id: ids.rollbackDrill, kind: "rollback", minutesToReturn: 4, minutesOfLoss: null, note: "One release with a broken check went back once." };

// ---- S16 ----

export const exampleChecks: LaunchCheck[] = launchCheckKeys.map((key) =>
  key === "W01"
    ? { key, version: 1, state: "passed", evidence: `Bought and refunded one course on ${sha.slice(0, 7)}.`, byName: "Test Admin", at }
    : key === "chineseReview"
      ? { key, version: 1, state: "failed", evidence: "Two pages were not read yet.", byName: "Test Admin", at }
      : { key, version: 0, state: "notYet", evidence: null, byName: null, at: null },
);
export const exampleLaunch: Launch = {
  version: 1,
  stage: "building",
  isEnforced: true,
  isPaused: false,
  scope: { course, maximumLearners: 10, from: "2027-03-01", to: "2027-03-31", purpose: "Find out if buying and learning work for real students." },
  learners: 1,
  agreements: [{ role: "owner", name: "Test Admin", at }],
  next: "pilot",
  blockers: ["checksMissing", "checksFailed", "blockingIssues", "notAgreed"],
  actions: ["editScope", "agree", "pause"],
};
export const exampleIssue: LaunchIssue = {
  id: ids.issue,
  version: 1,
  number: 1,
  title: "The receipt has no address",
  details: "Bought one course, opened the receipt, and the address was empty.",
  severity: "blocking",
  check: "W01",
  state: "open",
  note: null,
  byName: "Test Admin",
  createdAt: at,
  updatedAt: at,
};
export const examplePilotLearner: PilotLearner = { id: operationsIds.learner, name: "Test Student", email: "student@example.test", addedAt: at, hasBought: false };
export const exampleRelease: Release = {
  id: ids.release,
  version: 2,
  sha,
  deploymentId: "example-deployment-1",
  deployedAt: at,
  approvedBy: "Test Admin",
  state: "live",
  wasAutomatic: false,
  reviews: [{ point: "first15Minutes", isFine: true, note: "Signed in, played a lesson and saved an answer.", byName: "Test Admin", at }],
  dueReview: "firstHour",
};
export const exampleReleaseRecord: ReleaseRecord = {
  release: exampleRelease,
  stage: "building",
  scope: exampleLaunch.scope,
  agreements: exampleLaunch.agreements,
  checks: exampleChecks,
  openIssues: { blocking: 1, major: 0, minor: 0 },
  switches: switchKeys.map((key) => ({ key, isOn: false })),
  migrations: ["20270131100000_former_orders"],
  previousSha: "b".repeat(40),
  limits: measureKeys.map((key) => ({ key, limit: measures[key].limit })),
  restore: exampleDrill,
  rollback: rollbackDrill,
};

// ---- S17 ----

export const exampleQuote: PlaceQuote = {
  quote: "example-quote-for-one-gift",
  course,
  places: 1,
  currency: "HKD",
  eachCents: 63_000,
  totalCents: 63_000,
  accessDays: 365,
  acceptBy: "2027-04-02",
  terms: "The other person has 60 days to accept. Until then you can ask for your money back.",
};
export const exampleGift: Gift = {
  id: ids.gift,
  version: 1,
  course,
  email: "friend@example.test",
  state: "waiting",
  order: { id: operationsIds.order, number: "TEST-0001" },
  totalCents: 63_000,
  acceptBy: "2027-04-02",
  createdAt: at,
  canCancel: true,
};
export const exampleInvitation: CourseInvitation = {
  id: ids.invitation,
  version: 1,
  kind: "gift",
  from: "Test Student",
  message: "Good luck with your exams!",
  courses: [course],
  accessDays: 365,
  endsOn: null,
  acceptBy: "2027-04-02",
  state: "waiting",
  alreadyHasIt: false,
};
export const exampleGroup: CourseGroup = {
  id: ids.group,
  version: 1,
  kind: "group",
  name: "Example study group",
  courses: [course],
  places: 5,
  used: 1,
  state: "active",
  startsOn: null,
  endsOn: null,
  acceptBy: "2027-07-31",
  totalCents: 315_000,
  createdAt: at,
  canInvite: true,
};
export const exampleMember: GroupMember = { id: ids.member, version: 1, email: "friend@example.test", state: "waiting", invitedAt: later, canRemove: true };
export const exampleLicence: ManagedGroup = {
  group: {
    ...exampleGroup,
    id: ids.licence,
    kind: "school",
    name: "Example School",
    places: 40,
    used: 0,
    state: "awaitingPayment",
    startsOn: "2027-03-01",
    endsOn: "2027-08-31",
    acceptBy: "2027-08-31",
    totalCents: 1_600_000,
    canInvite: false,
  },
  contact: { name: null, email: "teacher@example.test" },
  agreement: "EX-2027-01",
  actions: ["confirmPayment", "end"],
};
