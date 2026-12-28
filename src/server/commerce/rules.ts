import "server-only";
import { sql, type Transaction } from "kysely";
import type { PaymentMethod, Receipt } from "../../contracts/commerce";
import { readEnv } from "../env";
import { paymentCompany } from "../payments/company";

/**
 * The selling rules that the client has not confirmed, one line each. docs/contracts/s04-commerce.md lists them.
 * The database works with whatever is passed to it, except the 90% and HK$1 limits, which its tables also check.
 */

/** How long an unpaid order keeps its places and its coupon use. */
export const holdMinutes = 30;

/** The payment page closes this long before the places are released, so that a last-second payment is not late. */
export const pageClosesEarlyMinutes = 5;

/** A new try at paying needs this much of the hold, so that there are always five minutes to pay. */
export const leastMinutesToPay = 10;

/** How long after the order a payment that the company is still working on can keep its places. */
export const processingHours = 24;

/** Above this, for everything paid back on one order together, a second person has to agree. In whole cents. */
export const secondApprovalAboveCents = 100_000;

/** What a friend gets off a first order, and what the student who gave the code gets for it. In whole cents. */
export const friendCents = 5_000;
export const rewardCents = 5_000;

export const offersReferrals = (): boolean => readEnv(process.env).REFERRALS === true;
export const offersSubscriptions = (): boolean => readEnv(process.env).SUBSCRIPTIONS === true && isSelling();

/** Courses for somebody else. A licence needs no payment company, because a school pays by bank. */
export const offersGifts = (): boolean => readEnv(process.env).GIFTS === true && isSelling();
export const offersGroups = (): boolean => readEnv(process.env).GROUP_PLACES === true && isSelling();
export const offersLicences = (): boolean => readEnv(process.env).SCHOOL_LICENCES === true;

/** Codes of students are worth nothing in a transaction that does not say this. */
export async function allowReferrals<Tables>(transaction: Transaction<Tables>): Promise<void> {
  if (offersReferrals()) await sql`select set_config('app.referrals', 'on', true)`.execute(transaction);
}

const madeUpIssuer: Receipt["issuer"] = {
  name: { en: "Example Education (made up)", "zh-HK": "示例教育（虛構）" },
  address: { en: "1 Example Road, Hong Kong", "zh-HK": "香港示例道1號" },
  registrationNumber: null,
};

/** The seller, for receipts, emails and `GET /seller`. Null in production until the client's details are set. */
export function receiptIssuer(): Receipt["issuer"] | null {
  const { APP_ENV, RECEIPT_ISSUER } = readEnv(process.env);
  return RECEIPT_ISSUER ?? (APP_ENV === "production" ? null : madeUpIssuer);
}

/** Lets this one transaction issue a receipt or a credit note. Each keeps the details of the day it was issued. */
export async function setIssuer<Tables>(transaction: Transaction<Tables>): Promise<void> {
  const issuer = receiptIssuer();
  await sql`select set_config('app.receipt_issuer', ${issuer ? JSON.stringify(issuer) : ""}, true)`.execute(transaction);
}

/**
 * Whether this server can take payments at all. It needs a payment company, the login that records what it says,
 * and the details for receipts.
 * The database also wants published refund terms before anything opens.
 */
export const isSelling = (): boolean =>
  paymentCompany() !== null && receiptIssuer() !== null && Boolean(readEnv(process.env).PAYMENTS_DATABASE_URL);

export const methodsOffered = (): PaymentMethod[] => [...(paymentCompany()?.methods ?? [])];
