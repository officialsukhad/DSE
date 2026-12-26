import "server-only";
import { sql } from "kysely";
import { paymentsDatabase } from "../database/access";
import { log } from "../log";
import { traced } from "../tracing";
import { paymentCompany, type PaymentCompany, type RefundRequest } from "./company";
import { applyRefund } from "./records";

/** The company is asked about one refund at most this often, however many pages show it. */
const askEverySeconds = 60;
const mostAtOnce = 25;

interface Due extends RefundRequest {
  readonly reference: string | null;
  readonly isFirst: boolean;
}

/**
 * Sends the refunds that were decided, and asks about those whose end nobody knows. For one order, or for all.
 * Call it after the decision is saved. If the company does not answer, the refund stays `processing` and is asked about
 * later. It is never assumed to have failed.
 */
export async function settleRefunds(orderId: string | null): Promise<void> {
  const company = paymentCompany();
  if (!company) return;
  const { rows } = await sql<{ due: Due }>`
    select due from app.refunds_to_settle(${company.name}, ${orderId}::uuid, ${`${askEverySeconds} seconds`}::interval, ${mostAtOnce}) as due
  `.execute(paymentsDatabase());
  for (const { due } of rows) {
    try {
      await applyRefund(company.name, await traced("payments.refund", () => askAbout(company, due)), null);
    } catch (error) {
      log("warn", "refund.checkFailed", {}, error);
    }
  }
}

/** A refund that the company does not know never reached it, so it is sent again under the same name. */
async function askAbout(company: PaymentCompany, { reference, isFirst, ...request }: Due) {
  const known = isFirst ? null : await company.findRefund({ refundId: request.refundId, try: request.try, reference });
  return known ?? (await company.createRefund(request));
}
