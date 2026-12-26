import "server-only";
import type { PaymentMethod } from "../../contracts/commerce";
import { readEnv } from "../env";

/**
 * The selling rules that the client has not confirmed, one line each. docs/contracts/s04-commerce.md lists them.
 * The database works with whatever is passed to it, except the 90% and HK$1 limits, which its tables also check.
 */

/** How long an unpaid order keeps its places and its coupon use. */
export const holdMinutes = 30;

/** Offered on the made-up payment page. A real company's are added here once each has been tested with it. */
const simulatedMethods: readonly PaymentMethod[] = ["fps", "alipayHk", "visa", "mastercard"];

/**
 * Whether this server can take payments at all. No payment company is connected yet, so production cannot. Anywhere
 * else the made-up one counts. The database also wants published refund terms before anything opens.
 */
export const isSelling = (): boolean => readEnv(process.env).APP_ENV !== "production";

export const methodsOffered = (): PaymentMethod[] => (isSelling() ? [...simulatedMethods] : []);
