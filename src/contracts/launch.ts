import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";
import { drillSchema, measureKeys } from "./monitoring";

/**
 * The pilot and the launch, S16: what is in it, what has to be true first, faults, who tries it, who agreed, and what is live.
 * Only a person moves the site from one stage to the next. The rules are in docs/contracts/s14-s17-launch.md.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const reasonSchema = messageSchema(500);

export const launchStages = ["building", "pilot", "open"] as const;
export type LaunchStage = (typeof launchStages)[number];

/** What has to be true. `pilot` ones before the first real student, `open` ones before everyone. */
export const launchChecks = {
  // Journeys of the brief. W10 went with the live classes.
  W01: "pilot",
  W02: "pilot",
  W03: "open",
  W04: "pilot",
  W05: "pilot",
  W06: "pilot",
  W07: "pilot",
  W08: "open",
  W09: "pilot",
  W11: "open",
  W12: "pilot",
  // What only the client or an outside office can settle.
  accounts: "pilot",
  educationBureau: "pilot",
  businessDetails: "pilot",
  legalTexts: "pilot",
  paymentAccount: "pilot",
  tutorAgreements: "pilot",
  chineseReview: "pilot",
  ownership: "pilot",
  // How the site is run.
  supportReady: "pilot",
  staffTrained: "pilot",
  backupRestored: "pilot",
  alertsReach: "pilot",
  realDevices: "pilot",
  accessibility: "pilot",
  securityReview: "pilot",
  loadHeld: "open",
  pilotReviewed: "open",
} as const satisfies Record<string, Exclude<LaunchStage, "building">>;
export type LaunchCheckKey = keyof typeof launchChecks;
export const launchCheckKeys = Object.keys(launchChecks) as [LaunchCheckKey, ...LaunchCheckKey[]];
const checkKeySchema = z.enum(launchCheckKeys);

export const checkStates = ["notYet", "passed", "failed"] as const;
/** `GET /launch-checks`, all of them in this order. */
export const launchCheckSchema = z.strictObject({
  key: checkKeySchema,
  /** 0 until something was saved. */
  version: z.int().nonnegative(),
  state: z.enum(checkStates),
  /** What was tried, on which version of the site, and where the proof is. */
  evidence: z.string().nullable(),
  byName: text.nullable(),
  at: moment.nullable(),
}).refine(({ state, evidence, at }) => (state === "notYet") === (evidence === null) && (at === null) === (evidence === null), { path: ["evidence"] });
export type LaunchCheck = z.infer<typeof launchCheckSchema>;
export const launchChecksResponseSchema = z.strictObject({ items: z.array(launchCheckSchema).length(launchCheckKeys.length) });
/** `PUT /launch-checks/{key}`. A change takes back every agreement to a stage that needs this check. */
export const saveCheckRequestSchema = z.strictObject({ version: z.int().nonnegative(), state: z.enum(["passed", "failed"]), evidence: messageSchema(2000) });

/** Why the site cannot go on yet. `pilotNotEnded` is before the last day of the pilot. */
export const launchBlockers = ["checksMissing", "checksFailed", "blockingIssues", "noScope", "notAgreed", "pilotNotEnded"] as const;
/** `client` is who the site belongs to, and `owner` is who built it. */
export const agreementRoles = ["client", "owner"] as const;
const agreementSchema = z.strictObject({ role: z.enum(agreementRoles), name: text, at: moment });
const scopeSchema = z.strictObject({ course: z.strictObject({ id, title: titleSchema }), maximumLearners: z.int().min(1).max(500), from: daySchema, to: daySchema, purpose: text });
/** `GET /launch`. Needs `setting.edit`, like everything here. */
export const launchSchema = z.strictObject({
  version: versionSchema,
  stage: z.enum(launchStages),
  /** False where the stages close nothing, such as on a developer's computer. The page then says so. */
  isEnforced: z.boolean(),
  /** Nobody new can register or buy while it is paused. Whoever has a course keeps it. */
  isPaused: z.boolean(),
  /** What the pilot is allowed to be. Null until it is written down. */
  scope: scopeSchema.nullable(),
  learners: count,
  /** Who agreed to `next`. Both have to, and they are two people. */
  agreements: z.array(agreementSchema).max(2),
  next: z.enum(["pilot", "open"]).nullable(),
  blockers: z.array(z.enum(launchBlockers)),
  actions: z.array(z.enum(["editScope", "agree", "goOn", "pause", "resume"])),
}).refine(({ stage, next }) => next === ({ building: "pilot", pilot: "open", open: null } as const)[stage], { path: ["next"] });
export type Launch = z.infer<typeof launchSchema>;
/** `PUT /launch/scope`. A change takes back the agreements. */
export const saveScopeRequestSchema = z.strictObject({ version: versionSchema, courseId: id, maximumLearners: z.int().min(1).max(500), from: daySchema, to: daySchema, purpose: messageSchema(1000) }).refine(({ from, to }) => from <= to, { path: ["to"] });
/** `POST /launch/agreements`. Needs `requireProof`. `name` is the person who agreed, whom the signed-in one may write down with where that was said. */
export const agreeRequestSchema = z.strictObject({ version: versionSchema, stage: z.enum(["pilot", "open"]), role: z.enum(agreementRoles), name: lineSchema(100).min(1), evidence: messageSchema(1000) });
/** `POST /launch/stage`. Needs `requireProof`. Refused with `ACTION_FORBIDDEN` while there is a blocker. */
export const goOnRequestSchema = z.strictObject({ version: versionSchema, stage: z.enum(["pilot", "open"]), reason: reasonSchema });
/** `POST /launch/pause`. Needs `requireProof`. Works at once, also with blockers. */
export const pauseLaunchRequestSchema = z.strictObject({ version: versionSchema, isPaused: z.boolean(), reason: reasonSchema });

// ---- Faults found while trying ----

export const issueSeverities = ["blocking", "major", "minor"] as const;
export const issueStates = ["open", "fixed", "checked", "accepted"] as const;
const issueShape = { title: lineSchema(200).min(1), details: messageSchema(4000), severity: z.enum(issueSeverities), check: checkKeySchema.nullable() };
/** `GET /launch-issues`. It must hold no personal data: the form says so. */
export const launchIssueSchema = z.strictObject({ id, version: versionSchema, number: z.int().positive(), ...issueShape, state: z.enum(issueStates), note: z.string().nullable(), byName: text.nullable(), createdAt: moment, updatedAt: moment })
  // Someone can live with a small fault. A blocking one has to be put right.
  .refine(({ severity, state }) => !(severity === "blocking" && state === "accepted"), { path: ["state"] });
export type LaunchIssue = z.infer<typeof launchIssueSchema>;
export const launchIssuesQuerySchema = pageQuerySchema.extend({ state: z.enum(issueStates).optional(), severity: z.enum(issueSeverities).optional() });
export const launchIssuesResponseSchema = pageSchema(launchIssueSchema);
/** `POST /launch-issues` */
export const addIssueRequestSchema = z.strictObject(issueShape);
/** `PUT /launch-issues/{id}` */
export const saveIssueRequestSchema = z.strictObject({ version: versionSchema, severity: z.enum(issueSeverities), state: z.enum(issueStates), note: messageSchema(1000) })
  .refine(({ severity, state }) => !(severity === "blocking" && state === "accepted"), { path: ["state"] });

// ---- Who tries it ----

/** `GET /pilot-learners`. Before `open`, only they can buy the course of the pilot. */
export const pilotLearnerSchema = z.strictObject({ id, name: text.nullable(), email: z.email(), addedAt: moment, hasBought: z.boolean() });
export type PilotLearner = z.infer<typeof pilotLearnerSchema>;
export const pilotLearnersResponseSchema = pageSchema(pilotLearnerSchema);
/** `PUT /pilot-learners/{learnerId}` and `DELETE /pilot-learners/{learnerId}`, without a body. Over `maximumLearners` is `ACTION_FORBIDDEN`. Taking someone out ends no access. */
export const pilotLearnerPath = (learnerId: string): `/${string}` => `/pilot-learners/${encodeURIComponent(learnerId)}`;

// ---- What is live ----

const shaSchema = z.string().regex(/^[0-9a-f]{40}$/);
export const releaseStates = ["live", "replaced", "rolledBack"] as const;
/** When a person looks at a new version. The last one is the next working day. */
export const watchPoints = ["first15Minutes", "firstHour", "nextWorkingDay"] as const;
/** `GET /releases`, newest first. The server writes one down when a version goes live. Nobody can type one in. */
export const releaseSchema = z.strictObject({
  id,
  version: versionSchema,
  sha: shaSchema,
  deploymentId: text,
  deployedAt: moment,
  approvedBy: text.nullable(),
  state: z.enum(releaseStates),
  /** True when the site went back to the version before by itself, because its checks failed. */
  wasAutomatic: z.boolean(),
  reviews: z.array(z.strictObject({ point: z.enum(watchPoints), isFine: z.boolean(), note: z.string(), byName: text.nullable(), at: moment })).max(watchPoints.length),
  /** The next one that nobody has done, once its time has come. */
  dueReview: z.enum(watchPoints).nullable(),
}).refine(({ state, wasAutomatic }) => !wasAutomatic || state === "rolledBack", { path: ["wasAutomatic"] })
  .refine(({ reviews, dueReview }) => reviews.every(({ point }) => point !== dueReview), { path: ["dueReview"] });
export type Release = z.infer<typeof releaseSchema>;
export const releasesResponseSchema = pageSchema(releaseSchema);
/** `POST /releases/{id}/reviews`. The reply is the release. Each point once. */
export const reviewReleaseRequestSchema = z.strictObject({ version: versionSchema, point: z.enum(watchPoints), isFine: z.boolean(), note: messageSchema(1000) });

/** Parts that are switched on the server, never on a page. */
export const switchKeys = ["livePayments", "ai", "subscriptions", "referrals", "gifts", "groups", "schoolLicences", "staffHelp"] as const;
/** `GET /releases/{id}`. All of it is as it was when this version went live, and only `release` ever changes. */
export const releaseRecordSchema = z.strictObject({
  release: releaseSchema,
  stage: z.enum(launchStages),
  scope: scopeSchema.nullable(),
  agreements: z.array(agreementSchema).max(2),
  checks: z.array(launchCheckSchema).length(launchCheckKeys.length),
  openIssues: z.strictObject({ blocking: count, major: count, minor: count }),
  switches: z.array(z.strictObject({ key: z.enum(switchKeys), isOn: z.boolean() })).length(switchKeys.length),
  /** The changes of the database that came with it. */
  migrations: z.array(text).max(200),
  previousSha: shaSchema.nullable(),
  limits: z.array(z.strictObject({ key: z.enum(measureKeys), limit: z.int().positive() })).length(measureKeys.length),
  /** The newest rehearsals of getting everything back. */
  restore: drillSchema.nullable(),
  rollback: drillSchema.nullable(),
});
export type ReleaseRecord = z.infer<typeof releaseRecordSchema>;
