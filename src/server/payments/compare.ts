import "server-only";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import { paymentsDatabase } from "../database/access";
import { log } from "../log";
import { traced } from "../tracing";
import { paymentCompany } from "./company";
import { applyPayment, applyRefund, askAbout } from "./records";
import { settleRefunds } from "./refunds";

const mostAtOnce = 25;

/** A payment that is newer than this may not be in the company's list yet. */
const newestMinutes = 60;

/**
 * Compares our records with the payment company's. What we missed is applied like a message, so a lost one still gives
 * the course. What does not fit changes nothing. It is written down once, and logged as an error for a person to look at.
 */
export async function compareRecords(from: Date): Promise<void> {
  const company = paymentCompany();
  if (!company) return;
  const database = paymentsDatabase();
  const { rows } = await sql<{ payment: { paymentId: string; reference: string | null } }>`
    select payment from app.payments_to_ask(${company.name}, ${mostAtOnce}) as payment
  `.execute(database);
  for (const { payment } of rows) await askAbout(payment);
  await settleRefunds(null);

  const to = new Date();
  const listed = await traced("payments.list", () => company.listRecords(from, to));
  if (!listed) return;
  for (const report of listed.payments) await applyPayment(company.name, report, sourceOf("payment", report));
  for (const report of listed.refunds) await applyRefund(company.name, report, sourceOf("refund", report));
  const { rows: missing } = await sql<{ count: number }>`
    select app.note_missing(${company.name}, ${from}, ${new Date(to.getTime() - newestMinutes * 60_000)},
      ${listed.payments.map(({ reference }) => reference)}::text[]) as count
  `.execute(database);
  if (missing[0]!.count > 0) log("error", "payment.missing");
}

/** The same record in the same state is looked at once, however often it is listed. */
function sourceOf(kind: "payment" | "refund", report: { readonly reference: string; readonly state: string }) {
  const bodyHash = createHash("sha256").update(JSON.stringify(report)).digest("hex");
  return { key: `compare:${kind}:${report.reference}:${report.state}:${bodyHash.slice(0, 16)}`, bodyHash, happenedAt: new Date() };
}
