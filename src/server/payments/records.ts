import "server-only";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import { processingHours, receiptIssuer } from "../commerce/rules";
import { paymentsDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { readRaw } from "../http/read-body";
import { wakeJobs } from "../jobs/run";
import { log } from "../log";
import { traced } from "../tracing";
import { paymentCompany, type PaymentReport } from "./company";

/** Far more than any message about one payment needs. */
const maximumBytes = 64 * 1024;

/** `contradicts` and `unknown` changed nothing, and a person has to look. */
type Outcome = "applied" | "late" | "repeated" | "contradicts" | "unknown";

/**
 * Applies what the company said, all of it or none. The database decides what it means, and gives the courses.
 * This is the only way that an order becomes paid.
 */
async function applyReport(
  company: string,
  { paymentId, reference, state, currency, amountCents, method }: PaymentReport,
  message: { readonly key: string; readonly bodyHash: string; readonly happenedAt: Date } | null,
): Promise<void> {
  const { rows } = await traced("payments.apply", () =>
    paymentsDatabase()
      .transaction()
      .execute(async (transaction) => {
        // Only for this transaction. A receipt keeps the details of the day it was issued.
        const issuer = receiptIssuer();
        await sql`select set_config('app.receipt_issuer', ${issuer ? JSON.stringify(issuer) : ""}, true)`.execute(transaction);
        return sql<{ outcome: Outcome }>`
          select app.apply_payment_report(
            ${company}, ${paymentId}::uuid, ${reference}, ${state}, ${currency}, ${amountCents}, ${method},
            ${message?.key ?? null}, ${message?.bodyHash ?? null}, ${message?.happenedAt ?? null}, ${`${processingHours} hours`}::interval
          ) as outcome
        `.execute(transaction);
      }),
  );
  const { outcome } = rows[0]!;
  if (outcome === "contradicts" || outcome === "unknown") log("error", `payment.${outcome}`);
  if (outcome === "applied") afterReply("jobs.failed", wakeJobs);
}

/** The entrance for the company's messages. Nothing is read before the signature is checked. */
export async function receiveMessage(request: Request): Promise<void> {
  const company = paymentCompany();
  if (!company) throw new ApiError("FEATURE_UNAVAILABLE");
  const body = await readRaw(request, maximumBytes);
  const message = company.readMessage(request.headers, body);
  if (!message) return;
  const bodyHash = createHash("sha256").update(body).digest("hex");
  await applyReport(company.name, message.report, { key: message.key, bodyHash, happenedAt: message.happenedAt });
}

/** Asks the company about a payment and applies the answer. No answer changes nothing, and is asked for again later. */
export async function askAbout(payment: { readonly paymentId: string; readonly reference: string | null }): Promise<void> {
  const company = paymentCompany();
  if (!company) return;
  try {
    const report = await traced("payments.find", () => company.findPayment(payment));
    if (report) await applyReport(company.name, report, null);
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
