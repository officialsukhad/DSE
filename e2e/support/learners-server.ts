import {
  accessChangeRequestSchema,
  accessChangeResponseSchema,
  accessPreviewRequestSchema,
  accessPreviewSchema,
  enrolmentsQuerySchema,
  enrolmentsResponseSchema,
  exportRequestSchema,
  learnerActionRequestSchema,
  learnerNoteRequestSchema,
  learnerSchema,
  learnersQuerySchema,
  learnersResponseSchema,
  type AccessPreview,
  type Learner,
} from "../../src/contracts/operations";
import type { Permission } from "../../src/contracts/permissions";
import { exampleEnrolment, exampleLearner } from "../../tests/support/operations-examples";
import { AiStaffServer } from "./ai-staff-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const summaryOf = ({ id, name, email, state, joinedOn, courses }: Learner) => ({ id, name, email, state, joinedOn, courses });
const otherLearner: Learner = { ...structuredClone(exampleLearner), id: "00000000-0000-4000-8000-000000009601", name: "Test Pupil", email: "pupil@example.test", courses: 0, access: [] };
/** The permission of what is in each file. */
const exportPermissions = { learners: "learner.view", enrolments: "access.grant", orders: "order.view", ledger: "financeReport.view", settlements: "settlement.manage", earnings: "earning.approve", supportReport: "analytics.view", analytics: "analytics.view", auditLog: "audit.view" } as const satisfies Record<string, Permission>;

/** Students, their access, and files that staff take out. */
export class LearnersServer extends AiStaffServer {
  learners: Learner[] = [structuredClone(exampleLearner), otherLearner].map((one) => structuredClone(one));
  readonly previews = new Map<string, AccessPreview & { learnerIds: string[] }>();
  accessChanges: { change: AccessPreview["change"]; learnerIds: string[]; reason: string }[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    const find = (id: string | undefined) => {
      const found = this.learners.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /learners", ({ context, query }) => {
      this.staff(context, "learner.view");
      const { q, state, courseId } = read(learnersQuerySchema, query);
      const items = this.learners.filter((one) => (!q || `${one.name} ${one.email}`.toLowerCase().includes(q.toLowerCase())) && (!state || one.state === state) && (!courseId || one.access.some(({ course }) => course.id === courseId)));
      return ok(learnersResponseSchema, { items: items.map(summaryOf), nextCursor: null });
    });
    this.on("GET /learners/*", ({ context, parts: [id] }) => {
      const viewer = this.staff(context, "learner.view");
      const learner = find(id);
      return ok(learnerSchema, viewer.may("access.grant") ? learner : { ...learner, mayBeSameAs: [], actions: learner.actions.filter((action) => action === "addNote") });
    });
    this.on("POST /learners/*/notes", ({ context, request, parts: [id] }) => {
      this.staff(context, "learner.view");
      const { text } = read(learnerNoteRequestSchema, this.body(request));
      find(id).notes.unshift({ id: this.newId(), at: this.now(), byName: "Tai Man Chan", text });
      return { status: 204 };
    });
    this.on("POST /learners/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "role.grant");
      const { action, version } = read(learnerActionRequestSchema, this.body(request));
      const learner = find(id);
      if (learner.version !== version) throw new Refusal("CONFLICT");
      this.proven(context);
      learner.version += 1;
      learner.devices = 0;
      if (action !== "resetDevices") {
        learner.state = action === "block" ? "blocked" : "active";
        learner.actions = learner.actions.map((one) => (one === action ? (action === "block" ? "unblock" : "block") : one));
      }
      return { status: 204 };
    });
    this.on("POST /access-changes/previews", ({ context, request }) => {
      const viewer = this.staff(context, "access.grant");
      const { learnerIds, change } = read(accessPreviewRequestSchema, this.body(request));
      if ((change.change === "end" || change.change === "transfer") && !viewer.may("access.revoke")) throw new Refusal("ACTION_FORBIDDEN");
      const people = learnerIds.map((id) => ({ id, learner: this.learners.find((one) => one.id === id) }));
      const accessOf = (learner: Learner) => learner.access.find(({ course }) => course.id === change.courseId);
      const why = (learner: Learner | undefined) => (!learner ? "notFound" : change.change === "grant" ? (accessOf(learner) ? "alreadyHasIt" : null) : accessOf(learner) ? null : "hasNone");
      const preview: AccessPreview = {
        id: this.newId(),
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        change,
        courseTitle: exampleEnrolment.course.title,
        willChange: people
          .filter(({ learner }) => !why(learner))
          .map(({ id, learner }) => ({ learnerId: id, name: learner!.name, endsAtNow: accessOf(learner!)?.endsAt ?? null, endsAtThen: "endsOn" in change ? new Date(`${change.endsOn}T23:59:59+08:00`).toISOString() : null })),
        skipped: people.flatMap(({ id, learner }) => {
          const reason = why(learner);
          return reason ? [{ learnerId: id, name: learner?.name ?? null, why: reason } as const] : [];
        }),
      };
      this.previews.set(preview.id, { ...preview, learnerIds: preview.willChange.map(({ learnerId }) => learnerId) });
      return ok(accessPreviewSchema, preview);
    });
    this.on("POST /access-changes", ({ context, request }) => {
      this.staff(context, "access.grant");
      const { previewId, reason } = read(accessChangeRequestSchema, this.body(request));
      const preview = this.previews.get(previewId);
      if (!preview) throw new Refusal("CONFLICT");
      this.proven(context);
      this.previews.delete(previewId);
      this.accessChanges.push({ change: preview.change, learnerIds: preview.learnerIds, reason });
      return ok(accessChangeResponseSchema, { changed: preview.learnerIds.length });
    });
    this.on("GET /enrolments", ({ context, query }) => {
      this.staff(context, "access.grant");
      const { state, source } = read(enrolmentsQuerySchema, query);
      const items = [exampleEnrolment].filter((one) => (!state || one.state === state) && (!source || one.source === source));
      return ok(enrolmentsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /exports", ({ context, request }) => {
      const { kind, from, to } = read(exportRequestSchema, this.body(request));
      this.staff(context, exportPermissions[kind]);
      if (from > to) throw new Refusal("VALIDATION_FAILED", [{ path: "to", code: "INVALID_FORMAT" }]);
      this.proven(context);
      return { status: 200, csv: "name,email\r\nStudent,student@example.test\r\n" };
    });
  }
}
