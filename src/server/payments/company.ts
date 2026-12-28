import "server-only";
import type { PaymentMethod, PaymentState } from "../../contracts/commerce";
import type { Locale } from "../../i18n/locales";
import { guardedCompany } from "../companies/guarded";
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
  /** Whether the student agreed that later payments are charged the same way. The page has to say so. */
  readonly renews: boolean;
}

/** A renewal, which the student agreed to when they paid the first time. */
export interface ChargeRequest {
  /** Ours. Asking again with the same one must give the same payment, never a second one. */
  readonly paymentId: string;
  /** The company's name for the payment that they agreed with. */
  readonly agreement: string;
  readonly orderNumber: string;
  readonly amountCents: number;
  readonly currency: string;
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

/** One try at paying money back. The refund and the number together are its name. */
export interface RefundTry {
  readonly refundId: string;
  readonly try: number;
}

export interface RefundRequest extends RefundTry {
  /** The company's name for the payment that the money goes back to. */
  readonly paymentReference: string;
  readonly amountCents: number;
  readonly currency: string;
}

export interface RefundReport extends RefundTry {
  /** The company's own name for it. */
  readonly reference: string;
  /** `failed` only when the company is sure that nothing was or will be paid back by this try. */
  readonly state: "processing" | "succeeded" | "failed";
  readonly currency: string;
  readonly amountCents: number;
}

/** The payer questioned a payment with their bank. */
export interface DisputeReport {
  readonly reference: string;
  readonly paymentId: string;
  readonly paymentReference: string;
  /** `won` means that we keep the money. */
  readonly state: "open" | "won" | "lost";
  /** In the company's words, if it says why. */
  readonly reason: string | null;
  /** The last moment for our answer, if there is one. */
  readonly answerBy: Date | null;
}

/** Our answer to a dispute. It has figures about the order and what Finance wrote, and never what a student learned. */
export interface DisputeEvidence {
  /** Ours. Sending the same one again must change nothing. */
  readonly disputeId: string;
  readonly reference: string;
  readonly facts: readonly { readonly kind: string; readonly value: string }[];
  readonly words: string;
}

export type PaymentMessage = {
  /** The company's own identifier for the message, the same when it is sent again. */
  readonly key: string;
  readonly happenedAt: Date;
} & (
  | { readonly kind: "payment"; readonly report: PaymentReport }
  | { readonly kind: "refund"; readonly report: RefundReport }
  | { readonly kind: "dispute"; readonly report: DisputeReport }
);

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
  /** Charges a renewal without a page. Asking again for the same payment must give the same one. */
  chargeAgain(request: ChargeRequest): Promise<PaymentReport>;
  /** Asks what became of a payment. Null if the company does not know it. */
  findPayment(payment: { readonly paymentId: string; readonly reference: string | null }): Promise<PaymentReport | null>;
  /** Stops a page from taking money. The money can still arrive if someone was quicker. */
  closePage(reference: string): Promise<void>;
  /** Pays back. Asking again for the same try must give the same refund, never a second one. */
  createRefund(request: RefundRequest): Promise<RefundReport>;
  /** Asks what became of a try. Null if the company does not know it, so it can be asked for again. */
  findRefund(refund: RefundTry & { readonly reference: string | null }): Promise<RefundReport | null>;
  /**
   * Gives the company our side of a dispute. Sending the same one again must change nothing, so "you already sent this" is a success.
   * Throws `CompanyRefused` only when the company is sure that it took nothing for this dispute, now or before. Then other words are sent.
   */
  sendEvidence(evidence: DisputeEvidence): Promise<void>;
  /**
   * Every payment and refund that the company has from this time, to compare with ours. One that did not come from us
   * gets the identifier of all zeros. Null if this company cannot say.
   */
  listRecords(from: Date, to: Date): Promise<{ readonly payments: readonly PaymentReport[]; readonly refunds: readonly RefundReport[] } | null>;
  /**
   * Checks the signature and the time of a message first, over the exact bytes, then reads it. Null for a real message
   * about something we do not use. Throws `ACTION_FORBIDDEN` for a message that is not from the company, or is too old.
   */
  readMessage(headers: Headers, body: Buffer): PaymentMessage | null;
}

/** Someone may be waiting for the page. */
const patienceMs = 15_000;

/**
 * The company this server uses, or null. No real one is connected yet, so production has none and sells nothing.
 * Everywhere else the made-up one answers.
 */
export function paymentCompany(): PaymentCompany | null {
  if (readEnv(process.env).APP_ENV === "production") return null;
  return guardedCompany("payments", patienceMs, simulatedCompany(), ["createPage", "chargeAgain", "findPayment", "closePage", "createRefund", "findRefund", "sendEvidence", "listRecords"]);
}
