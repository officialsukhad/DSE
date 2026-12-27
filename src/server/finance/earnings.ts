import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { addCompensationRuleRequestSchema, CompensationRule, compensationRulesResponseSchema, Earning, earningActionRequestSchema, earningsQuerySchema, earningsResponseSchema, FinanceReport } from "../../contracts/finance";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import type { dayRangeSchema } from "../http/day-range";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";

/** The report of Finance, and what tutors earn by the rules that the client approved. Both are worked out from the ledger. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];

export async function financeReport(session: Session, { from, to }: z.infer<typeof dayRangeSchema>): Promise<FinanceReport> {
  const asOf = new Date().toISOString();
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ report: Pick<FinanceReport, "total" | "unsettledCents" | "days" | "courses" | "methods"> }>`select app.finance_report(${from}, ${to}) as report`.execute(transaction);
    const { total, unsettledCents, days, courses, methods } = rows[0]!.report;
    return { from, to, asOf, currency: "HKD", total, unsettledCents, days, courses, methods };
  });
}

// ---- Rules ----

type RuleRow = Omit<CompensationRule, "course"> & { readonly courseId: string | null; readonly courseTitle: NonNullable<CompensationRule["course"]>["title"] | null };
const ruleColumns = sql`id, tutor_id, tutor_name, course_id, course_title, share_basis_points, fees_taken_off_first, starts_on, added_by_name`;
const toRule = (row: RuleRow): CompensationRule => ({
  id: row.id,
  tutorId: row.tutorId,
  tutorName: row.tutorName,
  course: row.courseId === null ? null : { id: row.courseId, title: row.courseTitle! },
  shareBasisPoints: row.shareBasisPoints,
  feesTakenOffFirst: row.feesTakenOffFirst,
  startsOn: row.startsOn,
  addedByName: row.addedByName,
});

export function listRules(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof compensationRulesResponseSchema>> {
  const cursors = pageCursors("compensationRules");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<RuleRow & { readonly createdAt: Date }>`
      select ${ruleColumns}, created_at from app.managed_rules where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toRule);
  });
}

export const addRule = (session: Session, body: z.infer<typeof addCompensationRuleRequestSchema>, key: string): Promise<CompensationRule> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "compensationRules.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_rule(${JSON.stringify(body)}::jsonb, ${hasProof(session)}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    const { rows } = await sql<RuleRow>`select ${ruleColumns} from app.managed_rules where id = ${id}`.execute(transaction);
    return toRule(rows[0]!);
  });

// ---- Months ----

interface EarningRow extends Pick<Earning, "id" | "version" | "month" | "state" | "feesKnown" | "paidOn" | "actions"> {
  readonly tutorId: string;
  readonly tutorName: string;
  readonly figures: Pick<Earning, "salesCents" | "refundsCents" | "feesCents" | "earnedCents" | "lines">;
  readonly approvedAt: Date | null;
}
const toEarning = ({ figures, ...row }: EarningRow): Earning => ({
  id: row.id,
  version: row.version,
  tutor: { id: row.tutorId, name: row.tutorName },
  month: row.month,
  state: row.state,
  currency: "HKD",
  salesCents: figures.salesCents,
  refundsCents: figures.refundsCents,
  feesCents: figures.feesCents,
  feesKnown: row.feesKnown,
  earnedCents: figures.earnedCents,
  lines: figures.lines,
  approvedAt: row.approvedAt?.toISOString() ?? null,
  paidOn: row.paidOn,
  actions: row.actions,
});

type EarningsQuery = z.infer<typeof earningsQuerySchema>;

/** Newest month first. A month as a number, such as 202701, puts them in order. */
async function findEarnings(transaction: Database, tutorId: string | null, { month, state, cursor, limit }: EarningsQuery): Promise<z.infer<typeof earningsResponseSchema>> {
  const cursors = pageCursors("earnings", tutorId, month, state);
  const after = cursors.read(cursor);
  const rules = await sql<{ hasRules: boolean }>`select app.has_rules() as has_rules`.execute(transaction);
  const { rows } = await sql<EarningRow & { readonly place: number }>`
    select * from (select *, replace(month, '-', '')::integer as place from app.show_earnings(${tutorId}, ${month ?? null})) earnings
    where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(place, id) < (${after.value}, ${after.id})` : sql`true`}
    order by place desc, id desc limit ${limit + 1}
  `.execute(transaction);
  return { ...cursors.page(rows, limit, ({ place, id }) => ({ value: place, id }), toEarning), hasRules: rules.rows[0]!.hasRules };
}

export const listEarnings = (session: Session, query: EarningsQuery) => asSignedIn(session, (transaction) => findEarnings(transaction, null, query));
/** Only the tutor's own, whatever else they are. */
export const listMyEarnings = (session: Session, query: EarningsQuery) => asSignedIn(session, (transaction) => findEarnings(transaction, session.personId, query));

export const actOnEarning = (session: Session, id: string, body: z.infer<typeof earningActionRequestSchema>, key: string): Promise<Earning> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "earnings.act", key, body: { id, ...body } }, async () => {
      const { rows } = await sql<{ id: string }>`select app.act_on_earning(${id}, ${body.action}, ${body.version}, ${body.paidOn}, ${hasProof(session)}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    const { rows } = await sql<EarningRow>`select * from app.show_earnings(null, null) where id = ${id}`.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return toEarning(rows[0]);
  });
