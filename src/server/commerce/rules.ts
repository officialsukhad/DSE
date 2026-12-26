import "server-only";
import type { PaymentMethod } from "../../contracts/commerce";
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

/**
 * Whether this server can take payments at all. It needs a payment company and the login that records what it says.
 * The database also wants published refund terms before anything opens.
 */
export const isSelling = (): boolean => paymentCompany() !== null && Boolean(readEnv(process.env).PAYMENTS_DATABASE_URL);

export const methodsOffered = (): PaymentMethod[] => [...(paymentCompany()?.methods ?? [])];
