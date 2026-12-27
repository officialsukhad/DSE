import type { BrowserContext } from "@playwright/test";
import {
  acceptProposalRequestSchema,
  createEntryRequestSchema,
  planEntriesQuerySchema,
  planEntriesResponseSchema,
  planEntrySchema,
  planProposalRequestSchema,
  planProposalSchema,
  removeEntryQuerySchema,
  saveEntryRequestSchema,
  savePlanRequestSchema,
  studyPlanSchema,
  studySessionRequestSchema,
  createReleaseRequestSchema,
  examDatesQuerySchema,
  examDatesResponseSchema,
  examReleaseSchema,
  examReleasesResponseSchema,
  releaseActionRequestSchema,
  releasesQuerySchema,
  saveExamReleaseRequestSchema,
  type ExamDates,
  type ExamRelease,
  type FixedDate,
  type PlanEntry,
  type PlanProposal,
  type StudyPlan,
} from "../../src/contracts/planner";
import { exampleEntries, exampleExamDates, exampleExamRelease, examplePlan, exampleProposal } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { LearningServer } from "./learning-server";
import { ok, read } from "./site-server";

type ReleaseCore = Omit<ExamRelease, "items">;

const daysFrom = (from: string, to: string) => {
  const days: string[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) days.push(new Date(at).toISOString().slice(0, 10));
  return days;
};

/** The study plan of one student. Its today is the one in `plan`, whatever day the test runs on. */
export class PlanningServer extends LearningServer {
  plan: StudyPlan = structuredClone(examplePlan);
  entries: PlanEntry[] = structuredClone(exampleEntries.entries);
  fixed: FixedDate[] = structuredClone(exampleEntries.fixed);
  /** What the next proposal says. */
  proposal: PlanProposal = structuredClone(exampleProposal);
  sessions = new Map<string, number>();
  examDates: ExamDates | null = structuredClone(exampleExamDates);
  examReleases: ExamRelease[] = [structuredClone(exampleExamRelease)];
  private accepted = new Set<string>();

  constructor(identity: IdentityServer) {
    super(identity);
    this.addPlan();
    this.addEntries();
    this.addProposals();
    this.addExamDates();
  }

  /** A password, and the second step for staff, given a moment ago. */
  protected proven(context: BrowserContext) {
    const missing = this.identity.missingProof(context);
    if (missing) throw new Refusal(missing);
  }

  private shown(entry: PlanEntry): PlanEntry {
    return { ...entry, isMissed: !entry.isDone && entry.day < this.plan.today };
  }
  private entry(context: BrowserContext, id: string, version: number): PlanEntry {
    this.learner(context, false);
    const found = this.entries.find((entry) => entry.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    if (found.version !== version) throw new Refusal("CONFLICT");
    return found;
  }

  private addPlan() {
    this.on("GET /study-plan", ({ context }) => {
      this.learner(context, false);
      return ok(studyPlanSchema, this.plan);
    });
    this.on("PUT /study-plan", ({ context, request }) => {
      this.learner(context, false);
      const { version, ...change } = read(savePlanRequestSchema, this.body(request));
      if (version !== this.plan.version) throw new Refusal("CONFLICT");
      this.plan = { ...this.plan, ...change, version: version + 1, isOutdated: true };
      return ok(studyPlanSchema, this.plan);
    });
    this.on("POST /study-sessions", ({ context, request }) => {
      this.learner(context, false);
      const { id, seconds } = read(studySessionRequestSchema, this.body(request));
      this.sessions.set(id, seconds);
      return { status: 204 };
    });
  }

  private addEntries() {
    this.on("GET /study-plan/entries", ({ context, query }) => {
      this.learner(context, false);
      const { from, to } = read(planEntriesQuerySchema, query);
      const days = daysFrom(from, to);
      if (days.length > 42) throw new Refusal("VALIDATION_FAILED");
      const isIn = ({ day }: { day: string }) => day >= from && day <= to;
      return ok(planEntriesResponseSchema, {
        entries: this.entries.filter(isIn).map((entry) => this.shown(entry)),
        fixed: this.fixed.filter(isIn),
        days: days.map((day) => ({
          day,
          plannedMinutes: this.entries.filter((entry) => entry.day === day).reduce((sum, { minutes }) => sum + minutes, 0),
          availableMinutes: this.plan.settings?.weekdayMinutes[(new Date(day).getUTCDay() + 6) % 7] ?? 0,
        })),
        missedBefore: this.entries.filter((entry) => entry.day < from && this.shown(entry).isMissed).length,
      });
    });
    this.on("POST /study-plan/entries", ({ context, request }) => {
      this.learner(context, false);
      const asked = read(createEntryRequestSchema, this.body(request));
      const made = { ...asked, version: 1, isDone: false, isMissed: false, source: "own", isKept: true, reason: null } as const;
      if (!this.entries.some(({ id }) => id === asked.id)) this.entries.push(made);
      return ok(planEntrySchema, made, 201);
    });
    this.on("PUT /study-plan/entries/*", ({ context, request, parts: [id] }) => {
      const { version, ...change } = read(saveEntryRequestSchema, this.body(request));
      const found = this.entry(context, id!, version);
      const isChanged = (["kind", "title", "subject", "day", "startsAt", "minutes"] as const).some((key) => found[key] !== change[key]);
      Object.assign(found, change, { version: version + 1, isKept: found.isKept || isChanged });
      return ok(planEntrySchema, this.shown(found));
    });
    this.on("DELETE /study-plan/entries/*", ({ context, query, parts: [id] }) => {
      const found = this.entry(context, id!, read(removeEntryQuerySchema, query).version);
      this.entries = this.entries.filter((entry) => entry !== found);
      return { status: 204 };
    });
  }

  private addProposals() {
    this.on("POST /study-plan/proposals", ({ context, request }) => {
      this.learner(context, false);
      const { kind, version } = read(planProposalRequestSchema, this.body(request));
      if (version !== this.plan.version) throw new Refusal("CONFLICT");
      this.proposal = { ...this.proposal, kind };
      return ok(planProposalSchema, this.proposal, 201);
    });
    this.on("POST /study-plan/proposals/*/accept", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { version } = read(acceptProposalRequestSchema, this.body(request));
      if (id !== this.proposal.id) throw new Refusal("NOT_FOUND");
      if (this.accepted.has(id)) return { status: 204 };
      if (version !== this.plan.version) throw new Refusal("CONFLICT");
      this.accepted.add(id);
      for (const { entryId, to } of this.proposal.moved) Object.assign(this.entries.find((entry) => entry.id === entryId) ?? {}, { day: to });
      this.entries = this.entries.filter((entry) => !this.proposal.removed.some(({ entryId }) => entryId === entry.id));
      for (const added of this.proposal.added) {
        this.entries.push({ ...added, id: crypto.randomUUID(), version: 1, isDone: false, isMissed: false, source: "plan", isKept: false, link: { kind: "none" } });
      }
      this.plan.isOutdated = false;
      return { status: 204 };
    });
  }

  /** One person enters, and another publishes. The account that sent it for review is not offered to publish it. */
  protected releaseFor<Item extends ReleaseCore>(context: BrowserContext, release: Item): Item {
    const { permissions } = this.staff(context, "referenceData.edit", "referenceData.publish");
    const canEdit = release.state === "draft" && permissions.includes("referenceData.edit");
    const canPublish = permissions.includes("referenceData.publish");
    const actions: Item["actions"] = canEdit ? ["submit"] : !canPublish ? [] : release.state === "inReview" ? ["return", "publish"] : release.state === "published" ? ["withdraw"] : [];
    return { ...release, canEdit, actions };
  }
  protected actOnRelease<Item extends ReleaseCore>(context: BrowserContext, release: Item, body: unknown): Item {
    const { action, version, note } = read(releaseActionRequestSchema, body);
    if (version !== release.version) throw new Refusal("CONFLICT");
    if (!this.releaseFor(context, release).actions.includes(action)) throw new Refusal("ACTION_FORBIDDEN");
    const state = ({ submit: "inReview", return: "draft", publish: "published", withdraw: "withdrawn" } as const)[action];
    return this.releaseFor(context, Object.assign(release, { state, note, version: version + 1 }));
  }

  private addExamDates() {
    this.on("GET /exam-dates", ({ context, query }) => {
      this.learner(context, false);
      const { year } = read(examDatesQuerySchema, query);
      return ok(examDatesResponseSchema, this.examDates?.year === year ? this.examDates : { year, source: null, items: [] });
    });
    const found = (id: string) => {
      const release = this.examReleases.find((one) => one.id === id);
      if (!release) throw new Refusal("NOT_FOUND");
      return release;
    };
    this.on("GET /managed-exam-dates", ({ context, query }) => {
      read(releasesQuerySchema, query);
      const items = this.examReleases.map((release) => {
        const { items, ...rest } = this.releaseFor(context, release);
        void items;
        return rest;
      });
      return ok(examReleasesResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-exam-dates", ({ context, request }) => {
      this.staff(context, "referenceData.edit");
      const { year } = read(createReleaseRequestSchema, this.body(request));
      const made: ExamRelease = { ...structuredClone(exampleExamRelease), id: crypto.randomUUID(), year, items: [], source: null };
      this.examReleases.unshift(made);
      return ok(examReleaseSchema, this.releaseFor(context, made), 201);
    });
    this.on("GET /managed-exam-dates/*", ({ context, parts: [id] }) => ok(examReleaseSchema, this.releaseFor(context, found(id!))));
    this.on("PUT /managed-exam-dates/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "referenceData.edit");
      const { version, ...change } = read(saveExamReleaseRequestSchema, this.body(request));
      const release = found(id!);
      if (version !== release.version) throw new Refusal("CONFLICT");
      return ok(examReleaseSchema, this.releaseFor(context, Object.assign(release, change, { version: version + 1 })));
    });
    this.on("POST /managed-exam-dates/*/actions", ({ context, request, parts: [id] }) => ok(examReleaseSchema, this.actOnRelease(context, found(id!), this.body(request))));
  }
}
