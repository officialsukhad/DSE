import "server-only";
import { settlementColumns } from "../../contracts/finance";
import { daySchema } from "../../contracts/learning";
import { readCsv } from "../learning/csv";

export interface StatementLine {
  readonly payment: string;
  readonly kind: "payment" | "refund" | "dispute";
  /** Below zero for what was paid back or lost. */
  readonly amount: number;
  readonly fee: number;
  /** The database's name for it. */
  readonly paid_on: string;
}

/** More than a busy month has. The database reads all of them in one request. */
const mostLines = 10_000;
const mostCents = 2_000_000_000;
const kinds = new Set(["payment", "refund", "dispute"]);

/**
 * Reads a statement with `settlementColumns` as its first row. Null if anything in it is not as agreed: half a statement
 * would show differences that are none. A real company's own form is turned into this one when there is an account.
 */
export function readStatement(bytes: Uint8Array): StatementLine[] | null {
  const [names, ...rows] = readCsv(bytes) ?? [];
  if (!names || names.cells.join() !== settlementColumns.join() || rows.length === 0 || rows.length > mostLines) return null;
  const lines: StatementLine[] = [];
  for (const { cells } of rows) {
    const [payment = "", kind = "", amountText = "", feeText = "", currency = "", day = ""] = cells;
    const [amount, fee] = [centsIn(amountText), centsIn(feeText)];
    if (cells.length !== settlementColumns.length || payment === "" || payment.length > 200 || !kinds.has(kind)) return null;
    if (amount === null || fee === null || amount === 0 || currency !== "HKD" || !daySchema.safeParse(day).success) return null;
    if (kind === "payment" && amount < 0) return null;
    // Some companies write what they paid back with a minus, and some without.
    lines.push({ payment, kind: kind as StatementLine["kind"], amount: kind === "payment" ? amount : -Math.abs(amount), fee, paid_on: day });
  }
  const total = lines.reduce((sum, { amount, fee }) => sum + Math.abs(amount) + Math.abs(fee), 0);
  return total <= mostCents ? lines : null;
}

function centsIn(text: string): number | null {
  if (!/^-?\d{1,10}$/.test(text)) return null;
  const cents = Number(text);
  // Minus nothing is nothing.
  return Math.abs(cents) <= mostCents ? cents + 0 : null;
}
