import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { versionSchema } from "./materials";

/**
 * How the site is doing, S15: figures against limits, alerts, who is told, and rehearsals.
 * It holds no address, message or name of a student. The rules are in docs/contracts/s14-s17-launch.md.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const reasonSchema = messageSchema(500);

/** What is agreed to hold. `docs/operations/decisions.md`, decision 16. */
export const loadModel = { learners: 50, minutes: 10, answersPerLearnerPerMinute: 4 } as const;
export const recoveryGoal = { minutesToReturn: 240, minutesOfLoss: 60 } as const;

export const measureUnits = ["milliseconds", "hundredthsOfPercent", "count", "minutes", "cents"] as const;
/** Every figure, its unit, and the limit it starts with. A Super admin can change a limit, never the figure. */
export const measures = {
  /** 95 of 100 requests are faster, over 5 minutes, and only from 20 requests on. The first two limits are the targets of the brief. */
  readTime: { unit: "milliseconds", limit: 500 },
  saveTime: { unit: "milliseconds", limit: 1000 },
  errorRate: { unit: "hundredthsOfPercent", limit: 100 },
  databaseConnections: { unit: "hundredthsOfPercent", limit: 8000 },
  cacheMisses: { unit: "hundredthsOfPercent", limit: 5000 },
  queueLength: { unit: "count", limit: 200 },
  queueAge: { unit: "minutes", limit: 10 },
  failedDeliveries: { unit: "count", limit: 5 },
  failedAnswerSaves: { unit: "count", limit: 1 },
  repeatedAttempts: { unit: "count", limit: 1 },
  repeatedMoney: { unit: "count", limit: 1 },
  paidWithoutAccess: { unit: "count", limit: 1 },
  settlementDifferences: { unit: "count", limit: 1 },
  marksNotReleased: { unit: "count", limit: 20 },
  videoErrors: { unit: "hundredthsOfPercent", limit: 200 },
  backupAge: { unit: "minutes", limit: 60 },
  providerCosts: { unit: "cents", limit: 50_000 },
} as const satisfies Record<string, { unit: (typeof measureUnits)[number]; limit: number }>;
export type MeasureKey = keyof typeof measures;
export const measureKeys = Object.keys(measures) as [MeasureKey, ...MeasureKey[]];
const measureKeySchema = z.enum(measureKeys);
const limitSchema = z.int().min(1).max(100_000_000);

export const measureStates = ["good", "over", "unknown"] as const;
/** One figure now. A figure that cannot be read is null and `unknown`, never zero. It is over when it reaches the limit. */
export const measureSchema = z.strictObject({
  key: measureKeySchema,
  version: versionSchema,
  value: count.nullable(),
  limit: limitSchema,
  state: z.enum(measureStates),
  /** The highest of the last 24 hours. */
  highest: count.nullable(),
  measuredAt: moment.nullable(),
}).refine(({ value, limit, state }) => state === (value === null ? "unknown" : value >= limit ? "over" : "good"), { path: ["state"] });
export type Measure = z.infer<typeof measureSchema>;
/** `GET /site-health`. Needs `integration.manage`, like everything here. */
export const siteHealthSchema = z.strictObject({ at: moment, release: text.nullable(), measures: z.array(measureSchema).length(measureKeys.length) })
  .refine(({ measures: list }) => new Set(list.map(({ key }) => key)).size === measureKeys.length, { path: ["measures"] });
export type SiteHealth = z.infer<typeof siteHealthSchema>;
/** `PUT /site-health/limits/{key}`. Needs `requireProof`. The reply is the measure. */
export const limitRequestSchema = z.strictObject({ version: versionSchema, limit: limitSchema, reason: reasonSchema });

// ---- Alerts ----

export const alertStates = ["open", "seen", "closed"] as const;
/** `GET /alerts`. One for each time a figure goes over, however often it is measured. It ends by itself, and a person closes it. */
export const alertSchema = z.strictObject({
  id,
  version: versionSchema,
  measure: measureKeySchema,
  /** A rehearsal, made with `POST /alerts/drill`. */
  isDrill: z.boolean(),
  state: z.enum(alertStates),
  /** Null when the alert is that the figure could not be read. */
  value: count.nullable(),
  limit: limitSchema,
  startedAt: moment,
  /** When the figure was good again. */
  endedAt: moment.nullable(),
  toldCount: count,
  seenBy: text.nullable(),
  seenAt: moment.nullable(),
  note: z.string().nullable(),
  actions: z.array(z.enum(["see", "close"])),
});
export type Alert = z.infer<typeof alertSchema>;
export const alertsQuerySchema = pageQuerySchema.extend({ state: z.enum(alertStates).optional() });
export const alertsResponseSchema = pageSchema(alertSchema);
/** `POST /alerts/{id}/actions`. Closing needs a note of what it was. */
export const alertActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("see"), version: versionSchema }),
  z.strictObject({ action: z.literal("close"), version: versionSchema, note: messageSchema(1000) }),
]);
/** `POST /alerts/drill`. Tells the same people as a real one, and says that it is a rehearsal. The reply is the alert. */
export const alertDrillRequestSchema = z.strictObject({ measure: measureKeySchema });

/** `GET /alert-recipients`, and `PUT /alert-recipients`, which needs `requireProof`. Only staff who hold `integration.manage` can be chosen. At least one, so that an alert always reaches someone. */
export const alertRecipientsSchema = z.strictObject({ version: versionSchema, people: z.array(z.strictObject({ id, name: text, isTold: z.boolean() })).max(100) });
export type AlertRecipients = z.infer<typeof alertRecipientsSchema>;
export const alertRecipientsRequestSchema = z
  .strictObject({ version: versionSchema, toldIds: z.array(id).min(1).max(20), reason: reasonSchema })
  .refine(({ toldIds }) => new Set(toldIds).size === toldIds.length, { path: ["toldIds"] });

// ---- Rehearsals ----

export const drillKinds = ["restore", "rollback", "load", "alert", "providerOutage", "support"] as const;
/** What a person did and measured. It is never changed afterwards. A mistake is put right with a new one. */
const drillShape = {
  kind: z.enum(drillKinds),
  ranOn: daySchema,
  hasPassed: z.boolean(),
  /** For `restore` and `rollback`: until the site worked again. */
  minutesToReturn: z.int().min(0).max(10_000).nullable(),
  /** For `restore`: the time whose changes were lost. */
  minutesOfLoss: z.int().min(0).max(10_000).nullable(),
  /** For `load`: how many people at once. */
  learners: z.int().min(1).max(100_000).nullable(),
  note: messageSchema(2000),
};
const fits = ({ kind, hasPassed, minutesToReturn, minutesOfLoss, learners }: { kind: (typeof drillKinds)[number]; hasPassed: boolean; minutesToReturn: number | null; minutesOfLoss: number | null; learners: number | null }) => {
  if ((kind === "restore" || kind === "rollback") !== (minutesToReturn !== null)) return "minutesToReturn";
  if ((kind === "restore") !== (minutesOfLoss !== null)) return "minutesOfLoss";
  if ((kind === "load") !== (learners !== null)) return "learners";
  // A rehearsal that missed the goal did not pass, whatever its form says.
  const isMissed = (minutesToReturn ?? 0) > recoveryGoal.minutesToReturn || (minutesOfLoss ?? 0) > recoveryGoal.minutesOfLoss || (learners !== null && learners < loadModel.learners);
  return hasPassed && isMissed ? "hasPassed" : null;
};
/** `POST /drills` */
export const addDrillRequestSchema = z.strictObject(drillShape).superRefine((drill, context) => {
  const path = fits(drill);
  if (path) context.addIssue({ code: "custom", path: [path], message: "does not fit the rest" });
});
/** `GET /drills` */
export const drillSchema = z.strictObject({ id, ...drillShape, release: text.nullable(), byName: text.nullable(), createdAt: moment });
export type Drill = z.infer<typeof drillSchema>;
export const drillsResponseSchema = pageSchema(drillSchema);
