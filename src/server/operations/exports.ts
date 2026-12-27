import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import type { exportKinds, exportRequestSchema } from "../../contracts/operations";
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

const exports: Partial<Record<Kind, Export>> = {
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
  if (!chosen) throw new ApiError("FEATURE_UNAVAILABLE");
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
