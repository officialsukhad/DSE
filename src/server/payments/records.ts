import "server-only";
import { createHash } from "node:crypto";
import { sql, type RawBuilder } from "kysely";
import { processingHours, setIssuer } from "../commerce/rules";
import { paymentsDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { readRaw } from "../http/read-body";
import { wakeJobs } from "../jobs/run";
import { log } from "../log";
import { traced } from "../tracing";
import { paymentCompany, type DisputeReport, type PaymentReport, type RefundReport } from "./company";

/** Far more than any message about one payment needs. */
const maximumBytes = 64 * 1024;

/** `contradicts` and `unknown` changed nothing, and a person has to look. */
type Outcome = "applied" | "late" | "repeated" | "contradicts" | "unknown";

/** Where a report came from. The database keeps each of these once. Null for the answer to a question of ours. */
interface Source {
  readonly key: string;
  readonly bodyHash: string;
  readonly happenedAt: Date;
}

/** All of what a report changes is saved, or none of it. The database decides what it means. */
async function apply(event: "payment" | "refund" | "dispute", call: RawBuilder<{ outcome: Outcome }>): Promise<void> {
  const { rows } = await traced("payments.apply", () =>
    paymentsDatabase()
      .transaction()
      .execute(async (transaction) => {
        await setIssuer(transaction);
        return call.execute(transaction);
      }),
  );
  const { outcome } = rows[0]!;
  if (outcome === "contradicts" || outcome === "unknown") log("error", `${event}.${outcome}`);
  if (outcome !== "applied") return;
  // Finance finds it with the filter for disputes. S13 has the work on it.
  if (event === "dispute") log("error", "payment.disputed");
  else afterReply("jobs.failed", wakeJobs);
}

/** The only way that an order becomes paid by what the company says. */
export const applyPayment = (
  company: string,
  { paymentId, reference, state, currency, amountCents, method }: PaymentReport,
  source: Source | null,
): Promise<void> =>
  apply(
    "payment",
    sql`select app.apply_payment_report(
      ${company}, ${paymentId}::uuid, ${reference}, ${state}, ${currency}, ${amountCents}, ${method},
      ${source?.key ?? null}, ${source?.bodyHash ?? null}, ${source?.happenedAt ?? null}, ${`${processingHours} hours`}::interval
    ) as outcome`,
  );

/** The only way that money goes back, a credit note is issued, or a refund ends an access. */
export const applyRefund = (
  company: string,
  { refundId, try: number, reference, state, currency, amountCents }: RefundReport,
  source: Source | null,
): Promise<void> =>
  apply(
    "refund",
    sql`select app.apply_refund_report(
      ${company}, ${refundId}::uuid, ${number}, ${reference}, ${state}, ${currency}, ${amountCents},
      ${source?.key ?? null}, ${source?.bodyHash ?? null}, ${source?.happenedAt ?? null}
    ) as outcome`,
  );

const applyDispute = (company: string, { paymentId, paymentReference, reference, state }: DisputeReport, source: Source): Promise<void> =>
  apply(
    "dispute",
    sql`select app.apply_dispute_report(
      ${company}, ${paymentId}::uuid, ${paymentReference}, ${reference}, ${state}, ${source.key}, ${source.bodyHash}, ${source.happenedAt}
    ) as outcome`,
  );

/** The entrance for the company's messages. Nothing is read before the signature is checked. */
export async function receiveMessage(request: Request): Promise<void> {
  const company = paymentCompany();
  if (!company) throw new ApiError("FEATURE_UNAVAILABLE");
  const body = await readRaw(request, maximumBytes);
  const message = company.readMessage(request.headers, body);
  if (!message) return;
  const source = { key: message.key, bodyHash: createHash("sha256").update(body).digest("hex"), happenedAt: message.happenedAt };
  if (message.kind === "payment") await applyPayment(company.name, message.report, source);
  else if (message.kind === "refund") await applyRefund(company.name, message.report, source);
  else await applyDispute(company.name, message.report, source);
}

/** Asks the company about a payment and applies the answer. No answer changes nothing, and is asked for again later. */
export async function askAbout(payment: { readonly paymentId: string; readonly reference: string | null }): Promise<void> {
  const company = paymentCompany();
  if (!company) return;
  try {
    const report = await traced("payments.find", () => company.findPayment(payment));
    if (report) await applyPayment(company.name, report, null);
  } catch (error) {
    log("warn", "payment.checkFailed", {}, error);
  }
}

/** Keeps the page of a payment. False if the student cancelled it meanwhile. */
export async function savePage(paymentId: string, { reference, url }: { readonly reference: string; readonly url: string }): Promise<boolean> {
  const { rows } = await sql<{ isOpen: boolean }>`
    select app.save_payment_page(${paymentId}::uuid, ${reference}, ${url}) as is_open
  `.execute(paymentsDatabase());
  return rows[0]!.isOpen;
}

/** Closes pages that nobody should pay on. If it fails, late money is still recorded, and Finance decides. */
export async function closePages(references: readonly string[]): Promise<void> {
  for (const reference of references) {
    await traced("payments.closePage", async () => paymentCompany()?.closePage(reference)).catch((error: unknown) =>
      log("warn", "payment.closeFailed", {}, error),
    );
  }
}
