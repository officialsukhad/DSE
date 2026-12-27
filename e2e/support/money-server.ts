import { pageQuerySchema } from "../../src/contracts/api";
import {
  acceptSettlementRequestSchema,
  addCompensationRuleRequestSchema,
  addSettlementRequestSchema,
  compensationRuleSchema,
  compensationRulesResponseSchema,
  disputeEvidenceRequestSchema,
  disputeNoteRequestSchema,
  disputeSchema,
  disputesQuerySchema,
  disputesResponseSchema,
  earningActionRequestSchema,
  earningSchema,
  earningsQuerySchema,
  earningsResponseSchema,
  explainProblemRequestSchema,
  financeReportSchema,
  settlementProblemSchema,
  settlementProblemsResponseSchema,
  settlementSchema,
  settlementsResponseSchema,
  type CompensationRule,
  type Dispute,
  type Earning,
  type FinanceReport,
  type Settlement,
  type SettlementProblem,
} from "../../src/contracts/finance";
import { analyticsQuerySchema, analyticsSchema, type Analytics } from "../../src/contracts/operations";
import { exampleAnalytics, exampleDispute, exampleEarning, exampleFinanceReport, exampleProblem, exampleSettlement } from "../../tests/support/operations-examples";
import { CampaignsServer } from "./campaigns-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

/** Statements against the ledger, disputes, the report, and what tutors earn. */
export class MoneyServer extends CampaignsServer {
  settlements: Settlement[] = [structuredClone(exampleSettlement)];
  problems: SettlementProblem[] = [structuredClone(exampleProblem)];
  disputes: Dispute[] = [structuredClone(exampleDispute)];
  financeReport: FinanceReport = structuredClone(exampleFinanceReport);
  analytics: Analytics = structuredClone(exampleAnalytics);
  rules: CompensationRule[] = [];
  earnings: Earning[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addSettlements();
    this.addDisputes();
    this.addEarnings();
    this.on("GET /analytics", ({ context, query }) => {
      const { area, from, to } = read(analyticsQuerySchema, query);
      this.staff(context, "analytics.view");
      const own = this.identity.readyViewer(context)!.workspaces;
      if (!own.includes("admin") && !own.some((workspace) => workspace === area)) throw new Refusal("ACTION_FORBIDDEN");
      return ok(analyticsSchema, { ...this.analytics, area, from, to });
    });
    this.on("GET /finance-report", ({ context, query }) => {
      this.staff(context, "financeReport.view");
      return ok(financeReportSchema, { ...this.financeReport, from: query.get("from")!, to: query.get("to")! });
    });
  }

  private moneyRecord<Item extends { id: string }>(items: Item[], id: string | undefined): Item {
    const found = items.find((item) => item.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }

  private addSettlements() {
    this.on("GET /settlements", ({ context, query }) => {
      this.staff(context, "settlement.manage");
      read(pageQuerySchema, query);
      return ok(settlementsResponseSchema, { items: this.settlements, nextCursor: null });
    });
    this.on("POST /settlements", ({ context, request }) => {
      this.staff(context, "settlement.manage");
      const { reference, payoutCents } = read(addSettlementRequestSchema, this.body(request));
      const made: Settlement = { ...structuredClone(exampleSettlement), id: this.newId(), reference, payoutCents, state: "checking" };
      this.settlements.unshift(made);
      return ok(settlementSchema, made, 201);
    });
    this.on("GET /settlements/*", ({ context, parts: [id] }) => {
      this.staff(context, "settlement.manage");
      return ok(settlementSchema, this.moneyRecord(this.settlements, id));
    });
    this.on("GET /settlements/*/problems", ({ context }) => {
      this.staff(context, "settlement.manage");
      return ok(settlementProblemsResponseSchema, { items: this.problems, nextCursor: null });
    });
    this.on("PUT /settlements/*/problems/*", ({ context, request, parts: [id, problemId] }) => {
      this.staff(context, "settlement.manage");
      const problem = Object.assign(this.moneyRecord(this.problems, problemId), read(explainProblemRequestSchema, this.body(request)));
      if (this.problems.every(({ explanation }) => explanation)) this.moneyRecord(this.settlements, id).canAccept = true;
      return ok(settlementProblemSchema, problem);
    });
    this.on("POST /settlements/*/accept", ({ context, request, parts: [id] }) => {
      this.staff(context, "settlement.manage");
      const { version, note } = read(acceptSettlementRequestSchema, this.body(request));
      const settlement = this.moneyRecord(this.settlements, id);
      if (settlement.version !== version || !settlement.canAccept) throw new Refusal("CONFLICT");
      this.proven(context);
      if (note === null && settlement.differenceCents !== 0) throw new Refusal("VALIDATION_FAILED", [{ path: "note", code: "REQUIRED" }]);
      return ok(settlementSchema, Object.assign(settlement, { state: "accepted", canAccept: false, acceptedBy: "Tai Man Chan", version: version + 1 }));
    });
  }

  private addDisputes() {
    this.on("GET /disputes", ({ context, query }) => {
      this.staff(context, "dispute.manage");
      const { state } = read(disputesQuerySchema, query);
      return ok(disputesResponseSchema, { items: this.disputes.filter((one) => !state || one.state === state), nextCursor: null });
    });
    this.on("GET /disputes/*", ({ context, parts: [id] }) => {
      this.staff(context, "dispute.manage");
      return ok(disputeSchema, this.moneyRecord(this.disputes, id));
    });
    this.on("POST /disputes/*/notes", ({ context, request, parts: [id] }) => {
      this.staff(context, "dispute.manage");
      const { text } = read(disputeNoteRequestSchema, this.body(request));
      this.moneyRecord(this.disputes, id).notes.push({ at: this.now(), byName: "Tai Man Chan", text });
      return { status: 204 };
    });
    this.on("POST /disputes/*/evidence", ({ context, request, parts: [id] }) => {
      this.staff(context, "dispute.manage");
      const { version, words } = read(disputeEvidenceRequestSchema, this.body(request));
      const dispute = this.moneyRecord(this.disputes, id);
      if (dispute.version !== version || !dispute.canSendEvidence || (dispute.triedWords ?? words) !== words) throw new Refusal("CONFLICT");
      this.proven(context);
      delete dispute.triedWords;
      Object.assign(dispute, { state: "evidenceSent", canSendEvidence: false, version: version + 1 });
      return { status: 204 };
    });
  }

  private addEarnings() {
    this.on("GET /compensation-rules", ({ context }) => {
      this.staff(context, "earning.approve");
      return ok(compensationRulesResponseSchema, { items: this.rules, nextCursor: null });
    });
    this.on("POST /compensation-rules", ({ context, request }) => {
      this.staff(context, "earning.approve");
      const { tutorId, shareBasisPoints, feesTakenOffFirst, startsOn } = read(addCompensationRuleRequestSchema, this.body(request));
      this.proven(context);
      const made: CompensationRule = { id: this.newId(), tutorId, tutorName: this.tutors.find(({ id }) => id === tutorId)?.name ?? "Test Tutor", course: null, shareBasisPoints, feesTakenOffFirst, startsOn, addedByName: "Tai Man Chan" };
      this.rules.unshift(made);
      return ok(compensationRuleSchema, made, 201);
    });
    this.on("GET /earnings", ({ context, query }) => {
      this.staff(context, "earning.approve");
      const { month, state } = read(earningsQuerySchema, query);
      return ok(earningsResponseSchema, { items: this.earnings.filter((one) => (!month || one.month === month) && (!state || one.state === state)), nextCursor: null, hasRules: this.rules.length > 0 });
    });
    this.on("POST /earnings/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "earning.approve");
      const { action, version, paidOn } = read(earningActionRequestSchema, this.body(request));
      const earning = this.moneyRecord(this.earnings, id);
      if (earning.version !== version || !earning.actions.includes(action)) throw new Refusal("CONFLICT");
      this.proven(context);
      const change = action === "approve" ? { state: "approved" as const, approvedAt: this.now(), actions: ["markPaid" as const] } : { state: "paid" as const, paidOn, actions: [] };
      return ok(earningSchema, Object.assign(earning, change, { version: version + 1 }));
    });
    this.on("GET /my-earnings", ({ context }) => {
      const viewer = this.identity.readyViewer(context);
      if (!viewer) throw new Refusal("UNAUTHENTICATED");
      if (!viewer.workspaces.includes("tutor")) throw new Refusal("FORBIDDEN");
      return ok(earningsResponseSchema, { items: this.earnings, nextCursor: null, hasRules: this.rules.length > 0 });
    });
  }

  /** An agreed rule and a month that has ended. */
  agreeEarnings(rule: CompensationRule) {
    this.rules = [structuredClone(rule)];
    this.earnings = [{ ...structuredClone(exampleEarning), actions: ["approve"] }];
  }
}
