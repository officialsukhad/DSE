import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import { analyticsAreas, type exportKinds, type exportRequestSchema } from "../../contracts/operations";
import type { Permission } from "../../contracts/permissions";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { isRange } from "../http/day-range";
import { requestId } from "../http/request-id";
import { holds, requireProof, type Session } from "../identity/session";

/** Files that staff take out. Each holds only what the same person sees on a page, through the same views. */

type Request = z.infer<typeof exportRequestSchema>;
type Kind = (typeof exportKinds)[number];
interface Export {
  readonly permission: Permission;
  /** In the order of the file. Whatever a query gives besides them is left out. */
  readonly columns: readonly string[];
  readonly query: (request: Request, most: number) => RawBuilder<Record<string, unknown>>;
}

export const mostRows = 5000;
const days = (column: string, { from, to }: Request) => sql`${sql.raw(column)} >= app.start_of_day(${from}::date) and ${sql.raw(column)} < app.start_of_day(${to}::date + 1)`;
const ofCourse = (column: string, { courseId }: Request) => (courseId ? sql`${sql.raw(column)} = ${courseId}` : sql`true`);

const exports: Record<Kind, Export> = {
  learners: {
    permission: "learner.view",
    columns: ["id", "name", "email", "state", "joinedOn", "courses"],
    query: (request, most) => sql`
      select * from app.managed_learners where ${days("created_at", request)}
        and ${request.courseId ? sql`id in (select person_id from app.managed_enrolments where course_id = ${request.courseId})` : sql`true`}
      order by created_at, id limit ${most}`,
  },
  enrolments: {
    permission: "access.grant",
    columns: ["id", "learnerId", "learnerName", "learnerEmail", "courseId", "courseTitleEn", "courseTitleZh", "state", "startsAt", "endsAt", "source", "orderNumber"],
    query: (request, most) => sql`
      select enrolments.*, learners.id as learner_id, learners.name as learner_name, learners.email as learner_email, enrolments.title ->> 'en' as course_title_en,
        enrolments.title ->> 'zh-HK' as course_title_zh, enrolments."order" ->> 'number' as order_number
      from app.managed_enrolments enrolments join app.managed_learners learners on learners.id = enrolments.person_id
      where ${days("enrolments.created_at", request)} and ${ofCourse("enrolments.course_id", request)} order by enrolments.created_at, enrolments.id limit ${most}`,
  },
  orders: {
    permission: "payment.view",
    columns: ["number", "state", "createdAt", "paidAt", "firstName", "lastName", "email", "currency", "subtotalCents", "discountCents", "totalCents", "refundedCents", "couponCode", "method"],
    query: (request, most) => sql`
      select * from app.managed_orders where ${days("created_at", request)}
        and ${request.courseId ? sql`id in (select order_id from app.managed_order_lines where course_id = ${request.courseId})` : sql`true`}
      order by created_at, id limit ${most}`,
  },
  // One row for each course in each line of the ledger. The sums are those of the finance report.
  ledger: {
    permission: "financeReport.view",
    columns: ["entryId", "recordedAt", "kind", "orderNumber", "payment", "method", "courseId", "courseTitleEn", "courseTitleZh", "salesCents", "discountCents", "refundedCents", "disputedCents", "otherCents", "feeCents", "netCents"],
    query: (request, most) => sql`
      select money.*, title ->> 'en' as course_title_en, title ->> 'zh-HK' as course_title_zh from app.export_money(${request.from}, ${request.to}) money
      where ${ofCourse("course_id", request)} order by recorded_at, entry_id, course_id limit ${most}`,
  },
  settlements: {
    permission: "settlement.manage",
    columns: ["statement", "receivedAt", "acceptedAt", "payment", "orderNumber", "kind", "amountCents", "feeCents", "paidOn", "ledgerCents"],
    query: (request, most) => sql`
      select * from app.managed_settlement_lines where paid_on::date between ${request.from}::date and ${request.to}::date order by received_at, settlement_id, position limit ${most}`,
  },
  // Whole months, from the month of the first day to the month of the last.
  earnings: {
    permission: "earning.approve",
    columns: ["month", "tutorId", "tutorName", "state", "paidOn", "courseId", "courseTitleEn", "courseTitleZh", "sold", "refunded", "salesCents", "refundsCents", "shareBasisPoints", "earnedCents"],
    query: (request, most) => sql`
      select months.month, months.tutor_id, months.tutor_name, months.state, months.paid_on, line #>> '{course,id}' as course_id, line #>> '{course,title,en}' as course_title_en, line #>> '{course,title,zh-HK}' as course_title_zh,
        (line ->> 'sold')::integer as sold, (line ->> 'refunded')::integer as refunded, (line ->> 'salesCents')::integer as sales_cents, (line ->> 'refundsCents')::integer as refunds_cents,
        (line ->> 'shareBasisPoints')::integer as share_basis_points, (line ->> 'earnedCents')::integer as earned_cents
      from app.show_earnings(null, null) months cross join lateral jsonb_array_elements(months.figures -> 'lines') line
      where months.month between left(${request.from}, 7) and left(${request.to}, 7) and ${request.courseId ? sql`line #>> '{course,id}' = ${request.courseId}` : sql`true`}
      order by months.month, months.tutor_name, months.tutor_id, course_id, share_basis_points limit ${most}`,
  },
  supportReport: {
    permission: "ticket.view",
    columns: ["figure", "queue", "value"],
    query: (request, most) => sql`
      with report as (select app.support_report(${request.from}, ${request.to}) as told)
      select key as figure, null as queue, value #>> '{}' as value from report, jsonb_each(told) where jsonb_typeof(value) <> 'object' and jsonb_typeof(value) <> 'array'
      union all select 'stars.' || key, null, value #>> '{}' from report, jsonb_each(told -> 'stars')
      union all select 'answeredInTime.' || key, null, value #>> '{}' from report, jsonb_each(case jsonb_typeof(told -> 'answeredInTime') when 'object' then told -> 'answeredInTime' else '{}' end)
      union all select figures.key, line ->> 'queue', figures.value #>> '{}' from report, jsonb_array_elements(told -> 'queues') line, jsonb_each(line) figures where figures.key <> 'queue'
      order by queue nulls first, figure limit ${most}`,
  },
  // Only the areas that this person sees. The row without a day is for all days together.
  analytics: {
    permission: "analytics.view",
    columns: ["area", "figure", "day", "value", "before", "of"],
    query: (request, most) => sql`
      with told as materialized (select area, place, app.analytics(area, ${request.from}, ${request.to}) -> 'figures' as figures from unnest(${[...analyticsAreas]}::text[]) with ordinality areas (area, place))
      select area, figure ->> 'key' as figure, days.day, days.value, days.before, days.of from told cross join lateral jsonb_array_elements(figures) with ordinality listed (figure, position)
      cross join lateral (
        select null as day, figure ->> 'value' as value, figure ->> 'before' as before, figure ->> 'of' as of
        union all select one ->> 'day', one ->> 'value', null, null from jsonb_array_elements(figure -> 'days') one
      ) days order by told.place, listed.position, days.day nulls first limit ${most}`,
  },
  auditLog: {
    permission: "audit.view",
    columns: ["id", "at", "actorId", "actorName", "action", "aboutKind", "aboutId", "aboutLabel", "reason", "changes", "requestId"],
    query: (request, most) => sql`
      select id, recorded_at as at, actor_id, actor_name, action, about ->> 'kind' as about_kind, about ->> 'id' as about_id, about ->> 'label' as about_label, reason,
        case when changes <> '[]' then changes::text end as changes, request_id
      from app.audit_log where ${days("recorded_at", request)} and ${request.courseId ? sql`action like 'course.%' and record_id = ${request.courseId}` : sql`true`} order by audit_log.id limit ${most}`,
  },
};

/** RFC 4180. A cell that a spreadsheet could run as a formula gets a quote in front. Numbers of ours stay numbers. */
export function toCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const cell = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
    const text = value instanceof Date ? value.toISOString() : typeof value === "string" ? value : JSON.stringify(value);
    const safe = /^[\s]*[=+\-@\t\r|%]/u.test(text) ? `'${text}` : text;
    return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  // The mark in front makes Excel read Chinese correctly.
  return `\uFEFF${[columns.join(","), ...rows.map((row) => columns.map((column) => cell(row[column])).join(","))].join("\r\n")}\r\n`;
}

export async function exportFile(session: Session, request: Request): Promise<{ readonly name: string; readonly text: string }> {
  const chosen = exports[request.kind];
  if (!holds(session, chosen.permission)) throw new ApiError("FORBIDDEN");
  requireProof(session);
  if (!isRange(request)) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "to", code: "OUT_OF_RANGE", min: 0, max: 366 }] });
  return asSignedIn(session, async (transaction) => {
    const { rows } = await chosen.query(request, mostRows + 1).execute(transaction);
    if (rows.length > mostRows) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "to", code: "OUT_OF_RANGE", min: 0, max: mostRows }] });
    await sql`select app.record_export(${request.kind}, ${rows.length}, ${request.reason}, ${requestId()})`.execute(transaction);
    return { name: `${request.kind}-${request.from}-${request.to}.csv`, text: toCsv(chosen.columns, rows) };
  });
}
