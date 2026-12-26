import "server-only";
import { sql } from "kysely";
import type { Receipt } from "../../contracts/commerce";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { displayName } from "../identity/details";
import type { Session } from "../identity/session";
import { knownMethod } from "./orders";

type Row = Omit<Receipt, "issuedAt" | "paidAt" | "student" | "receiptNumber" | "method"> & {
  readonly issuedAt: Date;
  readonly paidAt: Date;
  readonly method: string | null;
  readonly firstName: string;
  readonly lastName: string | null;
  readonly nameOrder: Parameters<typeof displayName>[1];
  readonly email: string;
};

/** For the student it belongs to, and for whoever may see payments. For anyone else it does not exist. */
export function readReceipt(session: Session, receiptId: string): Promise<Receipt> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_receipts where id = ${receiptId}
      union all select * from app.managed_receipts where id = ${receiptId}
      limit 1
    `.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    const { id, number, kind, issuedAt, orderNumber, issuer, lines, currency, subtotalCents, discountCents, totalCents, reference, ...row } = rows[0];
    return {
      id,
      number,
      kind,
      issuedAt: issuedAt.toISOString(),
      orderNumber,
      receiptNumber: null,
      issuer,
      student: { name: displayName(row, row.nameOrder), email: row.email },
      lines,
      currency,
      subtotalCents,
      discountCents,
      totalCents,
      paidAt: row.paidAt.toISOString(),
      method: knownMethod(row.method),
      reference,
    };
  });
}
