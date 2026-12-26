import "server-only";
import type { PaymentMethod, PaymentState } from "../../contracts/commerce";
import type { Locale } from "../../i18n/locales";
import { readEnv } from "../env";
import { simulatedCompany } from "./simulated";

/** What we ask to be paid. The company never learns who the student is. */
export interface PaymentRequest {
  /** Ours. Asking again with the same one must give the same page, never a second payment. */
  readonly paymentId: string;
  readonly orderNumber: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly locale: Locale;
  /** When the page must stop taking money. */
  readonly closesAt: Date;
  /** Where the student is sent afterwards. Arriving there proves nothing. */
  readonly returnUrl: string;
}

/** What the company says about one payment. Our server believes nothing else. */
export interface PaymentReport {
  readonly paymentId: string;
  /** The company's own name for it. */
  readonly reference: string;
  readonly state: PaymentState;
  /** As the company says, so it can differ from what we asked for. */
  readonly currency: string;
  readonly amountCents: number;
  readonly method: PaymentMethod | null;
}

export interface PaymentMessage {
  /** The company's own identifier for the message, the same when it is sent again. */
  readonly key: string;
  readonly happenedAt: Date;
  readonly report: PaymentReport;
}

/**
 * The payment company, behind one small interface. Never call it inside a database transaction. Anything it throws
 * means that nobody knows what happened, so ask again later and never assume.
 */
export interface PaymentCompany {
  /** Saved with each payment. */
  readonly name: string;
  readonly methods: readonly PaymentMethod[];
  /** Makes the company's own page. Card details are typed there and never reach us. */
  createPage(request: PaymentRequest): Promise<{ readonly reference: string; readonly url: string }>;
  /** Asks what became of a payment. Null if the company does not know it. */
  findPayment(payment: { readonly paymentId: string; readonly reference: string | null }): Promise<PaymentReport | null>;
  /** Stops a page from taking money. The money can still arrive if someone was quicker. */
  closePage(reference: string): Promise<void>;
  /**
   * Checks the signature and the time of a message first, over the exact bytes, then reads it. Null for a real message
   * about something we do not use. Throws `ACTION_FORBIDDEN` for a message that is not from the company, or is too old.
   */
  readMessage(headers: Headers, body: Buffer): PaymentMessage | null;
}

/**
 * The company this server uses, or null. No real one is connected yet, so production has none and sells nothing.
 * Everywhere else the made-up one answers.
 */
export function paymentCompany(): PaymentCompany | null {
  return readEnv(process.env).APP_ENV === "production" ? null : simulatedCompany();
}
