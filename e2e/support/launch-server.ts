import {
  addBatchRequestSchema,
  answerFormerPurchaseRequestSchema,
  batchVersionRequestSchema,
  comparisonProblemSchema,
  cutoffRequestSchema,
  decideOrderRequestSchema,
  explainComparisonRequestSchema,
  formerPurchaseSchema,
  formerPurchasesResponseSchema,
  importBatchRequestSchema,
  matchProductRequestSchema,
  migrationBatchesResponseSchema,
  migrationBatchSchema,
  migrationComparisonSchema,
  migrationOrderSchema,
  migrationOrdersQuerySchema,
  migrationOrdersResponseSchema,
  migrationProductSchema,
  migrationProductsQuerySchema,
  migrationProductsResponseSchema,
  migrationReportColumns,
  migrationSchema,
  openBatchRequestSchema,
  orderOutcomes,
  reversalSchema,
  reverseBatchRequestSchema,
  type FormerPurchase,
  type Migration,
  type MigrationBatch,
  type MigrationComparison,
  type MigrationOrder,
  type MigrationProduct,
} from "../../src/contracts/migration";
import { exampleBatch, exampleFormerOrder, exampleMigration, exampleMigrationComparison, exampleParentOrder, exampleProduct, exampleReversal, exampleWaitingProduct } from "../../tests/support/launch-examples";
import { paymentPageSchema } from "../../src/contracts/commerce";
import {
  addGiftRequestSchema,
  addGroupRequestSchema,
  addLicenceRequestSchema,
  answerInvitationRequestSchema,
  cancelGiftRequestSchema,
  courseGroupSchema,
  courseGroupsResponseSchema,
  courseInvitationSchema,
  courseInvitationsResponseSchema,
  giftSchema,
  giftsResponseSchema,
  groupMembersResponseSchema,
  inviteMembersRequestSchema,
  managedGroupActionRequestSchema,
  managedGroupSchema,
  managedGroupsQuerySchema,
  managedGroupsResponseSchema,
  placeQuoteRequestSchema,
  placeQuoteSchema,
  removeMemberRequestSchema,
  type CourseGroup,
  type CourseInvitation,
  type Gift,
  type GroupMember,
  type ManagedGroup,
  type PlaceQuote,
} from "../../src/contracts/group-orders";
import {
  addIssueRequestSchema,
  agreeRequestSchema,
  goOnRequestSchema,
  launchCheckSchema,
  launchChecks,
  launchChecksResponseSchema,
  launchIssueSchema,
  launchIssuesQuerySchema,
  launchIssuesResponseSchema,
  launchSchema,
  pauseLaunchRequestSchema,
  pilotLearnersResponseSchema,
  releaseRecordSchema,
  releaseSchema,
  releasesResponseSchema,
  reviewReleaseRequestSchema,
  saveCheckRequestSchema,
  saveIssueRequestSchema,
  saveScopeRequestSchema,
  watchPoints,
  type Launch,
  type LaunchCheck,
  type LaunchIssue,
  type PilotLearner,
  type Release,
} from "../../src/contracts/launch";
import {
  addDrillRequestSchema,
  alertActionRequestSchema,
  alertDrillRequestSchema,
  alertRecipientsRequestSchema,
  alertRecipientsSchema,
  alertSchema,
  alertsQuerySchema,
  alertsResponseSchema,
  drillSchema,
  drillsResponseSchema,
  limitRequestSchema,
  measures,
  measureSchema,
  siteHealthSchema,
  type Alert,
  type AlertRecipients,
  type Drill,
  type SiteHealth,
} from "../../src/contracts/monitoring";
import { exampleChecks, exampleDrill, exampleGroup, exampleHealth, exampleIssue, exampleLaunch, exampleLicence, exampleQuote, examplePilotLearner, exampleRecipients, exampleRelease, exampleReleaseRecord } from "../../tests/support/launch-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { OperationsServer } from "./operations-server";
import { ok, read } from "./site-server";

const noCounts = Object.fromEntries(orderOutcomes.map((key) => [key, 0])) as MigrationBatch["counts"];

/**
 * Answers the requests of S14 to S17 as docs/contracts/s14-s17-launch.md says, for what a real server cannot be told to do.
 * It checks every request and reply with the shared schemas. It proves what the pages do, and nothing about the real server.
 */
export class LaunchServer extends OperationsServer {
  migration: Migration = structuredClone(exampleMigration);
  products: MigrationProduct[] = structuredClone([exampleWaitingProduct, exampleProduct]);
  batches: MigrationBatch[] = [];
  formerOrders: MigrationOrder[] = structuredClone([exampleFormerOrder, exampleParentOrder]);
  comparison: MigrationComparison = structuredClone(exampleMigrationComparison);
  formerPurchases: FormerPurchase[] = [];
  siteHealth: SiteHealth = structuredClone(exampleHealth);
  alerts: Alert[] = [];
  recipients: AlertRecipients = structuredClone(exampleRecipients);
  drills: Drill[] = [structuredClone(exampleDrill)];
  launch: Launch = structuredClone(exampleLaunch);
  checks: LaunchCheck[] = structuredClone(exampleChecks);
  issues: LaunchIssue[] = [structuredClone(exampleIssue)];
  pilotLearners: PilotLearner[] = [structuredClone(examplePilotLearner)];
  releases: Release[] = [structuredClone(exampleRelease)];
  /** The price of one place. A test changes it to play a new price between reading and paying. */
  quote: PlaceQuote = structuredClone(exampleQuote);
  gifts: Gift[] = [];
  groups: CourseGroup[] = [];
  members: GroupMember[] = [];
  invitations: CourseInvitation[] = [];
  managedGroups: ManagedGroup[] = [structuredClone(exampleLicence)];
  /** What a batch that is worked on becomes, once the page has seen it at work. */
  private readonly becoming = new Map<string, Partial<MigrationBatch>>();

  constructor(identity: IdentityServer) {
    super(identity);
    this.addMigration();
    this.addBatches();
    this.addFormerPurchases();
    this.addMonitoring();
    this.addLaunch();
    this.addIssues();
    this.addPilotAndReleases();
    this.addGiving();
    this.addGroups();
    this.addManagedGroups();
  }

  private batch(id: string | undefined, version?: number) {
    const found = this.batches.find((one) => one.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    if (version !== undefined && found.version !== version) throw new Refusal("CONFLICT");
    return found;
  }

  private allows(batch: MigrationBatch, action: MigrationBatch["actions"][number]) {
    if (!batch.actions.includes(action)) throw new Refusal("ACTION_FORBIDDEN");
  }

  private work(batch: MigrationBatch, now: Partial<MigrationBatch>, then: Partial<MigrationBatch>) {
    this.becoming.set(batch.id, then);
    return ok(migrationBatchSchema, Object.assign(batch, now, { version: batch.version + 1 }));
  }

  private outdateChecked() {
    for (const batch of this.batches) if (batch.state === "checked") Object.assign(batch, { state: "outdated", version: batch.version + 1, actions: ["recheck"] });
  }

  private addMigration() {
    this.on("GET /migration", ({ context }) => {
      this.staff(context, "migration.run");
      return ok(migrationSchema, this.migration);
    });
    this.on("PUT /migration/cutoff", ({ context, request }) => {
      this.staff(context, "migration.run");
      const { version, cutoffAt } = read(cutoffRequestSchema, this.body(request));
      if (version !== this.migration.version) throw new Refusal("CONFLICT");
      this.proven(context);
      Object.assign(this.migration, { cutoffAt, version: version + 1 });
      this.outdateChecked();
      return ok(migrationSchema, this.migration);
    });
    this.on("GET /migration-products", ({ context, query }) => {
      this.staff(context, "migration.run");
      const { state, q } = read(migrationProductsQuerySchema, query);
      const items = this.products.filter((one) => (!state || one.state === state) && (!q || `${one.title} ${one.sku}`.toLowerCase().includes(q.toLowerCase())));
      return ok(migrationProductsResponseSchema, { items, nextCursor: null });
    });
    this.on("PUT /migration-products/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const asked = read(matchProductRequestSchema, this.body(request));
      const product = this.products.find((one) => one.id === id);
      if (!product) throw new Refusal("NOT_FOUND");
      if (product.version !== asked.version) throw new Refusal("CONFLICT");
      if (!product.canChange) throw new Refusal("ACTION_FORBIDDEN");
      const decided = asked.state === "matched" ? { state: asked.state, course: { id: asked.courseId, title: exampleProduct.course!.title }, access: asked.access } : { state: asked.state, course: null, access: null };
      Object.assign(product, decided, { version: asked.version + 1, decidedBy: "Tai Man Chan" });
      this.outdateChecked();
      return ok(migrationProductSchema, product);
    });
  }

  private addBatches() {
    this.on("GET /migration-batches", ({ context }) => {
      this.staff(context, "migration.run");
      return ok(migrationBatchesResponseSchema, { items: this.batches, nextCursor: null });
    });
    this.on("POST /migration-batches", ({ context, request }) => {
      this.staff(context, "migration.run");
      const asked = read(addBatchRequestSchema, this.body(request));
      if (!this.migration.store) throw new Refusal("ACTION_FORBIDDEN");
      const file = asked.source === "file" ? this.files.get(asked.fileId)?.record : undefined;
      if (asked.source === "file" && file?.purpose !== "shopifyOrders") throw new Refusal("VALIDATION_FAILED", [{ path: "fileId", code: "INVALID_FORMAT" }]);
      if (asked.source === "connection" && this.migration.connection !== "ready") throw new Refusal("ACTION_FORBIDDEN");
      const batch: MigrationBatch = {
        ...structuredClone(exampleBatch),
        id: this.newId(),
        source: asked.source,
        fileName: file?.name ?? null,
        hash: null,
        state: "checking",
        found: { rows: 0, orders: 0, buyers: 0, products: 0, refunds: 0, withoutEmail: 0, withNote: 0 },
        counts: { ...noCounts },
        totals: [],
        progress: { done: 0, total: 0 },
        actions: [],
      };
      this.batches.unshift(batch);
      const { hash, found, counts, totals, progress, actions } = structuredClone(exampleBatch);
      this.becoming.set(batch.id, { state: "checked", hash, found, counts, totals, progress, actions });
      return ok(migrationBatchSchema, batch, 201);
    });
    this.on("GET /migration-batches/*", ({ context, parts: [id] }) => {
      this.staff(context, "migration.run");
      const batch = this.batch(id);
      const reply = ok(migrationBatchSchema, structuredClone(batch));
      const next = this.becoming.get(batch.id);
      this.becoming.delete(batch.id);
      if (next) Object.assign(batch, next, { version: batch.version + 1 });
      return reply;
    });
    this.on("POST /migration-batches/*/recheck", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const batch = this.batch(id, read(batchVersionRequestSchema, this.body(request)).version);
      this.allows(batch, "recheck");
      return this.work(batch, { state: "checking", actions: [] }, { state: "checked", hash: "f".repeat(64), actions: ["recheck", "import"] });
    });
    this.on("POST /migration-batches/*/import", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const { version, hash } = read(importBatchRequestSchema, this.body(request));
      const batch = this.batch(id, version);
      this.allows(batch, "import");
      if (batch.hash !== hash) throw new Refusal("CONFLICT");
      this.proven(context);
      const { ready } = batch.counts;
      const counts = { ...batch.counts, ready: 0, imported: ready };
      return this.work(batch, { state: "importing", progress: { done: 0, total: ready }, actions: ["pause"] }, { state: "imported", counts, importedAt: this.now(), progress: { done: ready, total: ready }, actions: ["open", "reverse"] });
    });
    this.on("POST /migration-batches/*/pause", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const batch = this.batch(id, read(batchVersionRequestSchema, this.body(request)).version);
      this.allows(batch, "pause");
      this.becoming.delete(batch.id);
      return ok(migrationBatchSchema, Object.assign(batch, { state: "paused", version: batch.version + 1, actions: ["resume", "reverse"] }));
    });
    this.on("GET /migration-batches/*/orders", ({ context, query, parts: [id] }) => {
      this.staff(context, "migration.run");
      this.batch(id);
      const { outcome, exception, q } = read(migrationOrdersQuerySchema, query);
      const items = this.formerOrders.filter((one) => (!outcome || one.outcome === outcome) && (!exception || one.exceptions.includes(exception)) && (!q || one.sourceNumber.includes(q)));
      return ok(migrationOrdersResponseSchema, { items, nextCursor: null });
    });
    this.on("PUT /migration-orders/*/decision", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const { version, decision, reason } = read(decideOrderRequestSchema, this.body(request));
      const order = this.formerOrders.find((one) => one.id === id);
      if (!order) throw new Refusal("NOT_FOUND");
      if (order.version !== version) throw new Refusal("CONFLICT");
      this.proven(context);
      const learner = decision.kind === "learner" ? { id: decision.learnerId, label: this.learners.find((one) => one.id === decision.learnerId)?.name ?? "" } : order.learner;
      Object.assign(order, { version: version + 1, decision, reason, decidedBy: "Tai Man Chan", learner });
      this.outdateChecked();
      return ok(migrationOrderSchema, order);
    });
    this.on("GET /migration-batches/*/comparison", ({ context, parts: [id] }) => {
      this.staff(context, "migration.run");
      this.batch(id);
      return ok(migrationComparisonSchema, this.comparison);
    });
    this.on("PUT /migration-batches/*/comparison/problems/*", ({ context, request, parts: [id, problemId] }) => {
      this.staff(context, "migration.run");
      this.batch(id);
      const { explanation } = read(explainComparisonRequestSchema, this.body(request));
      const problem = this.comparison.problems.find((one) => one.id === problemId);
      if (!problem) throw new Refusal("NOT_FOUND");
      return ok(comparisonProblemSchema, Object.assign(problem, { explanation }));
    });
    this.on("POST /migration-batches/*/open", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const { version, note } = read(openBatchRequestSchema, this.body(request));
      const batch = this.batch(id, version);
      this.allows(batch, "open");
      if (this.comparison.problems.some(({ explanation }) => explanation === null)) throw new Refusal("ACTION_FORBIDDEN");
      if (!this.comparison.isBalanced && !note) throw new Refusal("VALIDATION_FAILED", [{ path: "note", code: "REQUIRED" }]);
      this.proven(context);
      return ok(migrationBatchSchema, Object.assign(batch, { state: "opened", openedAt: this.now(), version: version + 1, actions: ["reverse"] }));
    });
    this.on("GET /migration-batches/*/reversal", ({ context, parts: [id] }) => {
      this.staff(context, "migration.run");
      this.batch(id);
      return ok(reversalSchema, exampleReversal);
    });
    this.on("POST /migration-batches/*/reverse", ({ context, request, parts: [id] }) => {
      this.staff(context, "migration.run");
      const batch = this.batch(id, read(reverseBatchRequestSchema, this.body(request)).version);
      this.allows(batch, "reverse");
      this.proven(context);
      return this.work(batch, { state: "reversing", actions: [] }, { state: "reversed" });
    });
    this.on("GET /migration-batches/*/report", ({ context, parts: [id] }) => {
      this.staff(context, "migration.run");
      this.batch(id);
      return { status: 200, csv: `${migrationReportColumns.join(",")}\r\n#1001,ready,,,HKD,63000,10000,notAsked\r\n` };
    });
  }

  private addMonitoring() {
    this.on("GET /site-health", ({ context }) => {
      this.staff(context, "integration.manage");
      return ok(siteHealthSchema, this.siteHealth);
    });
    this.on("PUT /site-health/limits/*", ({ context, request, parts: [key] }) => {
      this.staff(context, "integration.manage");
      const { version, limit } = read(limitRequestSchema, this.body(request));
      const measure = this.siteHealth.measures.find((one) => one.key === key);
      if (!measure) throw new Refusal("NOT_FOUND");
      if (measure.version !== version) throw new Refusal("CONFLICT");
      this.proven(context);
      const state = measure.value === null ? "unknown" : measure.value >= limit ? "over" : "good";
      return ok(measureSchema, Object.assign(measure, { limit, state, version: version + 1 }));
    });
    this.on("GET /alerts", ({ context, query }) => {
      this.staff(context, "integration.manage");
      const { state } = read(alertsQuerySchema, query);
      return ok(alertsResponseSchema, { items: this.alerts.filter((one) => !state || one.state === state), nextCursor: null });
    });
    this.on("POST /alerts/drill", ({ context, request }) => {
      this.staff(context, "integration.manage");
      const { measure } = read(alertDrillRequestSchema, this.body(request));
      const { limit } = measures[measure];
      const toldCount = this.recipients.people.filter(({ isTold }) => isTold).length;
      const alert: Alert = { id: this.newId(), version: 1, measure, isDrill: true, state: "open", value: limit, limit, startedAt: this.now(), endedAt: null, toldCount, seenBy: null, seenAt: null, note: null, actions: ["see", "close"] };
      this.alerts.unshift(alert);
      return ok(alertSchema, alert, 201);
    });
    this.on("POST /alerts/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "integration.manage");
      const asked = read(alertActionRequestSchema, this.body(request));
      const alert = this.alerts.find((one) => one.id === id);
      if (!alert) throw new Refusal("NOT_FOUND");
      if (alert.version !== asked.version) throw new Refusal("CONFLICT");
      const seen = { seenBy: alert.seenBy ?? "Tai Man Chan", seenAt: alert.seenAt ?? this.now() };
      const next: Partial<Alert> = asked.action === "see" ? { state: "seen", actions: ["close"] } : { state: "closed", note: asked.note, actions: [] };
      return ok(alertSchema, Object.assign(alert, seen, next, { version: asked.version + 1 }));
    });
    this.on("GET /alert-recipients", ({ context }) => {
      this.staff(context, "integration.manage");
      return ok(alertRecipientsSchema, this.recipients);
    });
    this.on("PUT /alert-recipients", ({ context, request }) => {
      this.staff(context, "integration.manage");
      const { version, toldIds } = read(alertRecipientsRequestSchema, this.body(request));
      if (version !== this.recipients.version) throw new Refusal("CONFLICT");
      this.proven(context);
      this.recipients = { version: version + 1, people: this.recipients.people.map((one) => ({ ...one, isTold: toldIds.includes(one.id) })) };
      return ok(alertRecipientsSchema, this.recipients);
    });
    this.on("GET /drills", ({ context }) => {
      this.staff(context, "integration.manage");
      return ok(drillsResponseSchema, { items: this.drills, nextCursor: null });
    });
    this.on("POST /drills", ({ context, request }) => {
      this.staff(context, "integration.manage");
      const drill: Drill = { ...read(addDrillRequestSchema, this.body(request)), id: this.newId(), release: null, byName: "Tai Man Chan", createdAt: this.now() };
      this.drills.unshift(drill);
      return ok(drillSchema, drill, 201);
    });
  }

  /** Works out what is in the way, as the server does. */
  private weighed(change: Partial<Launch> = {}): Launch {
    const launch = Object.assign(this.launch, change, { learners: this.pilotLearners.length });
    launch.next = launch.stage === "building" ? "pilot" : launch.stage === "pilot" ? "open" : null;
    const needed = this.checks.filter(({ key }) => launchChecks[key] === "pilot" || launch.next === "open");
    const blockers: [Launch["blockers"][number], boolean][] = [
      ["checksMissing", needed.some(({ state }) => state === "notYet")],
      ["checksFailed", needed.some(({ state }) => state === "failed")],
      ["blockingIssues", this.issues.some(({ severity, state }) => severity === "blocking" && state !== "checked")],
      ["noScope", launch.scope === null],
      ["notAgreed", launch.agreements.length < 2],
    ];
    launch.blockers = launch.next ? blockers.filter(([, isThere]) => isThere).map(([key]) => key) : [];
    const canGoOn = launch.next !== null && launch.blockers.length === 0;
    launch.actions = ["editScope", ...(launch.next && launch.agreements.length < 2 ? (["agree"] as const) : []), ...(canGoOn ? (["goOn"] as const) : []), launch.isPaused ? "resume" : "pause"];
    return launch;
  }

  private changeLaunch(version: number, change: Partial<Launch>) {
    if (version !== this.launch.version) throw new Refusal("CONFLICT");
    return ok(launchSchema, this.weighed({ ...change, version: version + 1 }));
  }

  private addLaunch() {
    this.on("GET /launch", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(launchSchema, this.weighed());
    });
    this.on("PUT /launch/scope", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const { version, courseId, ...scope } = read(saveScopeRequestSchema, this.body(request));
      return this.changeLaunch(version, { scope: { ...scope, course: { ...exampleLaunch.scope!.course, id: courseId } }, agreements: [] });
    });
    this.on("POST /launch/agreements", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const { version, role, name } = read(agreeRequestSchema, this.body(request));
      this.proven(context);
      if (this.launch.agreements.some((one) => one.name === name || one.role === role)) throw new Refusal("ACTION_FORBIDDEN");
      return this.changeLaunch(version, { agreements: [...this.launch.agreements, { role, name, at: this.now() }] });
    });
    this.on("POST /launch/stage", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const { version, stage } = read(goOnRequestSchema, this.body(request));
      this.proven(context);
      if (stage !== this.launch.next || this.weighed().blockers.length > 0) throw new Refusal("ACTION_FORBIDDEN");
      return this.changeLaunch(version, { stage, agreements: [] });
    });
    this.on("POST /launch/pause", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const { version, isPaused } = read(pauseLaunchRequestSchema, this.body(request));
      this.proven(context);
      return this.changeLaunch(version, { isPaused });
    });
    this.on("GET /launch-checks", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(launchChecksResponseSchema, { items: this.checks });
    });
    this.on("PUT /launch-checks/*", ({ context, request, parts: [key] }) => {
      this.staff(context, "setting.edit");
      const { version, state, evidence } = read(saveCheckRequestSchema, this.body(request));
      const check = this.checks.find((one) => one.key === key);
      if (!check) throw new Refusal("NOT_FOUND");
      if (check.version !== version) throw new Refusal("CONFLICT");
      this.launch.agreements = [];
      return ok(launchCheckSchema, Object.assign(check, { version: version + 1, state, evidence, byName: "Tai Man Chan", at: this.now() }));
    });
  }

  private addIssues() {
    this.on("GET /launch-issues", ({ context, query }) => {
      this.staff(context, "setting.edit");
      const { state, severity } = read(launchIssuesQuerySchema, query);
      return ok(launchIssuesResponseSchema, { items: this.issues.filter((one) => (!state || one.state === state) && (!severity || one.severity === severity)), nextCursor: null });
    });
    this.on("POST /launch-issues", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const issue: LaunchIssue = { ...read(addIssueRequestSchema, this.body(request)), id: this.newId(), version: 1, number: this.issues.length + 1, state: "open", note: null, byName: "Tai Man Chan", createdAt: this.now(), updatedAt: this.now() };
      this.issues.unshift(issue);
      return ok(launchIssueSchema, issue, 201);
    });
    this.on("PUT /launch-issues/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "setting.edit");
      const { version, ...change } = read(saveIssueRequestSchema, this.body(request));
      const issue = this.issues.find((one) => one.id === id);
      if (!issue) throw new Refusal("NOT_FOUND");
      if (issue.version !== version) throw new Refusal("CONFLICT");
      return ok(launchIssueSchema, Object.assign(issue, change, { version: version + 1, updatedAt: this.now() }));
    });
  }

  private addPilotAndReleases() {
    this.on("GET /pilot-learners", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(pilotLearnersResponseSchema, { items: this.pilotLearners, nextCursor: null });
    });
    this.on("PUT /pilot-learners/*", ({ context, parts: [id] }) => {
      this.staff(context, "setting.edit");
      const learner = this.learners.find((one) => one.id === id);
      if (!learner) throw new Refusal("NOT_FOUND");
      if (!this.launch.scope || this.pilotLearners.length >= this.launch.scope.maximumLearners) throw new Refusal("ACTION_FORBIDDEN");
      if (!this.pilotLearners.some((one) => one.id === id)) this.pilotLearners.unshift({ id: learner.id, name: learner.name, email: learner.email, addedAt: this.now(), hasBought: false });
      return { status: 204 };
    });
    this.on("DELETE /pilot-learners/*", ({ context, parts: [id] }) => {
      this.staff(context, "setting.edit");
      this.pilotLearners = this.pilotLearners.filter((one) => one.id !== id);
      return { status: 204 };
    });
    this.on("GET /releases", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(releasesResponseSchema, { items: this.releases, nextCursor: null });
    });
    this.on("GET /releases/*", ({ context, parts: [id] }) => {
      this.staff(context, "setting.edit");
      const release = this.releases.find((one) => one.id === id);
      if (!release) throw new Refusal("NOT_FOUND");
      return ok(releaseRecordSchema, { ...exampleReleaseRecord, release });
    });
    this.on("POST /releases/*/reviews", ({ context, request, parts: [id] }) => {
      this.staff(context, "setting.edit");
      const { version, ...review } = read(reviewReleaseRequestSchema, this.body(request));
      const release = this.releases.find((one) => one.id === id);
      if (!release) throw new Refusal("NOT_FOUND");
      if (release.version !== version || release.reviews.some(({ point }) => point === review.point) || !watchPoints.includes(review.point)) throw new Refusal("CONFLICT");
      return ok(releaseSchema, Object.assign(release, { version: version + 1, dueReview: null, reviews: [...release.reviews, { ...review, byName: "Tai Man Chan", at: this.now() }] }));
    });
  }

  private isOn(...offers: ("gifts" | "groups" | "schoolLicences")[]) {
    if (!offers.some((offer) => this.offerOptions[offer])) throw new Refusal("FEATURE_UNAVAILABLE");
  }

  private addGiving() {
    this.on("POST /place-quotes", ({ context, request }) => {
      this.learner(context, false);
      const asked = read(placeQuoteRequestSchema, this.body(request));
      this.isOn(asked.kind === "gift" ? "gifts" : "groups");
      const places = asked.kind === "gift" ? 1 : asked.places;
      return ok(placeQuoteSchema, { ...this.quote, places, totalCents: places * this.quote.eachCents });
    });
    this.on("GET /gifts", ({ context }) => {
      this.learner(context, false);
      this.isOn("gifts");
      return ok(giftsResponseSchema, { items: this.gifts, nextCursor: null });
    });
    this.on("POST /gifts", ({ context, request }) => {
      this.learner(context, false);
      this.isOn("gifts");
      const { quote, email } = read(addGiftRequestSchema, this.body(request));
      if (quote !== this.quote.quote) throw new Refusal("CONFLICT");
      // The only account of a test is the one that gives. The real server never says that an email has an account.
      if (this.identity.accounts.has(email)) throw new Refusal("VALIDATION_FAILED", [{ path: "email", code: "INVALID_FORMAT" }]);
      return ok(paymentPageSchema, { orderId: this.newId(), url: "https://payments.example.invalid/pay" }, 201);
    });
    this.on("POST /gifts/*/cancel", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      this.isOn("gifts");
      const { version } = read(cancelGiftRequestSchema, this.body(request));
      const gift = this.gifts.find((one) => one.id === id);
      if (!gift) throw new Refusal("NOT_FOUND");
      if (gift.version !== version) throw new Refusal("CONFLICT");
      return ok(giftSchema, Object.assign(gift, { state: "cancelled", canCancel: false, version: version + 1 }));
    });
    this.on("GET /course-invitations", ({ context }) => {
      this.learner(context, false);
      this.isOn("gifts", "groups", "schoolLicences");
      return ok(courseInvitationsResponseSchema, { items: this.invitations, nextCursor: null });
    });
    this.on("POST /course-invitations/*/answer", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { version, answer } = read(answerInvitationRequestSchema, this.body(request));
      const invitation = this.invitations.find((one) => one.id === id);
      if (!invitation) throw new Refusal("NOT_FOUND");
      if (invitation.version !== version) throw new Refusal("CONFLICT");
      return ok(courseInvitationSchema, Object.assign(invitation, { state: answer === "accept" ? "accepted" : "declined", version: version + 1 }));
    });
  }

  private addGroups() {
    const groupOf = (id: string | undefined, version?: number) => {
      const found = this.groups.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (version !== undefined && found.version !== version) throw new Refusal("CONFLICT");
      return found;
    };
    this.on("GET /course-groups", ({ context }) => {
      this.learner(context, false);
      this.isOn("groups", "schoolLicences");
      return ok(courseGroupsResponseSchema, { items: this.groups, nextCursor: null });
    });
    this.on("POST /course-groups", ({ context, request }) => {
      this.learner(context, false);
      this.isOn("groups");
      const { quote, name, places } = read(addGroupRequestSchema, this.body(request));
      if (quote !== this.quote.quote) throw new Refusal("CONFLICT");
      this.groups.unshift({ ...structuredClone(exampleGroup), id: this.newId(), name, places, used: 0, state: "awaitingPayment", canInvite: false, totalCents: places * this.quote.eachCents });
      return ok(paymentPageSchema, { orderId: this.newId(), url: "https://payments.example.invalid/pay" }, 201);
    });
    this.on("GET /course-groups/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      return ok(courseGroupSchema, groupOf(id));
    });
    this.on("GET /course-groups/*/members", ({ context, parts: [id] }) => {
      this.learner(context, false);
      groupOf(id);
      return ok(groupMembersResponseSchema, { items: this.members, nextCursor: null });
    });
    this.on("POST /course-groups/*/members", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { version, emails } = read(inviteMembersRequestSchema, this.body(request));
      const group = groupOf(id, version);
      const added = emails.filter((email) => !this.members.some((one) => one.email === email));
      if (group.used + added.length > group.places) throw new Refusal("ACTION_FORBIDDEN");
      this.members.unshift(...added.map((email): GroupMember => ({ id: this.newId(), version: 1, email, state: "waiting", invitedAt: this.now(), canRemove: true })));
      return ok(courseGroupSchema, Object.assign(group, { used: group.used + added.length, version: version + 1 }));
    });
    this.on("POST /course-groups/*/members/*/remove", ({ context, request, parts: [id, memberId] }) => {
      this.learner(context, false);
      const { version } = read(removeMemberRequestSchema, this.body(request));
      const group = groupOf(id);
      const member = this.members.find((one) => one.id === memberId);
      if (!member) throw new Refusal("NOT_FOUND");
      if (member.version !== version || !member.canRemove) throw new Refusal("CONFLICT");
      Object.assign(member, { state: "withdrawn", canRemove: false, version: version + 1 });
      return ok(courseGroupSchema, Object.assign(group, { used: group.used - 1, version: group.version + 1 }));
    });
  }

  private addManagedGroups() {
    this.on("GET /managed-groups", ({ context, query }) => {
      this.staff(context, "subscription.manage");
      this.isOn("gifts", "groups", "schoolLicences");
      const { kind, state } = read(managedGroupsQuerySchema, query);
      return ok(managedGroupsResponseSchema, { items: this.managedGroups.filter(({ group }) => (!kind || group.kind === kind) && (!state || group.state === state)), nextCursor: null });
    });
    this.on("POST /managed-groups", ({ context, request }) => {
      this.staff(context, "subscription.manage");
      this.isOn("schoolLicences");
      const { name, courses, places, startsOn, endsOn, agreement, contactEmail } = read(addLicenceRequestSchema, this.body(request));
      this.proven(context);
      const course = exampleLicence.group.courses[0]!;
      const added: ManagedGroup = {
        ...structuredClone(exampleLicence),
        group: { ...exampleLicence.group, id: this.newId(), name, places, startsOn, endsOn, acceptBy: endsOn, courses: courses.map(({ courseId }) => ({ ...course, id: courseId })), totalCents: courses.reduce((sum, { cents }) => sum + cents, 0) },
        contact: { name: null, email: contactEmail },
        agreement,
      };
      this.managedGroups.unshift(added);
      return ok(managedGroupSchema, added, 201);
    });
    this.on("POST /managed-groups/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "subscription.manage");
      const asked = read(managedGroupActionRequestSchema, this.body(request));
      const found = this.managedGroups.find(({ group }) => group.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.group.version !== asked.version) throw new Refusal("CONFLICT");
      this.proven(context);
      const isPaid = asked.action === "confirmPayment";
      Object.assign(found.group, { state: isPaid ? "active" : "ended", canInvite: isPaid, version: asked.version + 1 });
      found.actions = isPaid ? ["end"] : [];
      return ok(managedGroupSchema, found);
    });
  }

  private addFormerPurchases() {
    this.on("GET /former-purchases", ({ context }) => {
      this.learner(context, false);
      return ok(formerPurchasesResponseSchema, { items: this.formerPurchases, nextCursor: null });
    });
    this.on("POST /former-purchases/*/answer", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { version, answer } = read(answerFormerPurchaseRequestSchema, this.body(request));
      const purchase = this.formerPurchases.find((one) => one.id === id);
      if (!purchase) throw new Refusal("NOT_FOUND");
      if (purchase.version !== version) throw new Refusal("CONFLICT");
      return ok(formerPurchaseSchema, Object.assign(purchase, { state: answer === "accept" ? "accepted" : "declined", version: version + 1 }));
    });
  }
}
