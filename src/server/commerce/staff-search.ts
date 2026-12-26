import "server-only";
import { sql, type RawBuilder } from "kysely";
import { displayName } from "../identity/details";

export interface StudentRow {
  readonly firstName: string;
  readonly lastName: string | null;
  readonly nameOrder: Parameters<typeof displayName>[1];
}

/** As the order has it, from the day of buying. */
export const studentName = (student: StudentRow): string => displayName(student, student.nameOrder);

/**
 * Whether a row of a `managed_` view, which has the student's name and email, is about what staff typed: an order or
 * receipt number, the company's reference, or the start of a word in the name or email.
 * It reads every row. Give the words an index of their own when there are many thousand orders.
 */
export function matches(typed: string, { order, reference }: { readonly order: string; readonly reference: RawBuilder<unknown> }) {
  const number = typed.trim().toUpperCase();
  return sql<boolean>`(
    ${sql.ref(order)} in (select id from app.managed_orders where number = ${number})
    or ${sql.ref(order)} in (select order_id from app.managed_receipts where number = ${number})
    or ${reference}
    or (
      btrim(app.search_words(${typed})) <> '' and strpos(
        app.search_words(concat_ws(' ', first_name, last_name, first_name, email)) || app.search_words(concat(last_name, first_name)),
        rtrim(app.search_words(${typed}))
      ) > 0
    )
  )`;
}

/** Days in Hong Kong, both included. */
export function madeBetween({ from, to }: { readonly from?: string | undefined; readonly to?: string | undefined }) {
  const start = (day: string) => sql`(${day}::date::timestamp at time zone 'Asia/Hong_Kong')`;
  return sql<boolean>`(
    ${from ? sql`created_at >= ${start(from)}` : sql`true`}
    and ${to ? sql`created_at < ${start(to)} + interval '1 day'` : sql`true`}
  )`;
}
