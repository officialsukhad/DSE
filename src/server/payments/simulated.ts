import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { paymentMethods, paymentStates } from "../../contracts/commerce";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { keyed } from "../keyed";
import type { PaymentCompany } from "./company";

/** Messages older than this are refused, so that a copied one cannot be used later. */
const oldestMs = 5 * 60 * 1000;

const reference = z.string().min(1).max(100);
const money = { currency: z.string().regex(/^[A-Z]{3}$/), amountCents: z.int().min(1).max(2_000_000_000) };
const base = { id: z.string().min(1).max(100), happenedAt: z.iso.datetime() };
/** Each is about one thing. */
const messageSchema = z.union([
  z.strictObject({
    ...base,
    payment: z.strictObject({ id: z.uuid(), reference, state: z.enum(paymentStates), ...money, method: z.enum(paymentMethods).nullable() }),
  }),
  z.strictObject({
    ...base,
    refund: z.strictObject({
      refundId: z.uuid(),
      try: z.int().positive(),
      reference,
      state: z.enum(["processing", "succeeded", "failed"]),
      ...money,
    }),
  }),
  z.strictObject({
    ...base,
    dispute: z.strictObject({ reference, paymentId: z.uuid(), paymentReference: reference, state: z.enum(["open", "won", "lost"]), reason: z.string().min(1).max(500).nullable().default(null), answerBy: z.iso.datetime().nullable().default(null) }),
  }),
]);

/**
 * A made-up payment company, for every site but the real one. No money moves and it proves nothing about a real company.
 * It keeps nothing: its page does not exist, and `sendPaymentMessage` in the test support sends what it would say.
 */
export function simulatedCompany(): PaymentCompany {
  // Anyone could then have a course for nothing.
  if (readEnv(process.env).APP_ENV === "production") throw new Error("The made-up payment service never runs in production");
  return {
    name: "simulated",
    methods: ["fps", "alipayHk", "visa", "mastercard"],
    createPage({ paymentId, orderNumber, amountCents, currency, returnUrl }) {
      const url = new URL(`https://payments.example.invalid/pay/${paymentId}`);
      url.search = new URLSearchParams({ order: orderNumber, amount: String(amountCents), currency, return: returnUrl }).toString();
      return Promise.resolve({ reference: `simulated-${paymentId}`, url: url.href });
    },
    // It has the money only once a message says so.
    chargeAgain: ({ paymentId, amountCents, currency }) =>
      Promise.resolve({ paymentId, reference: `simulated-${paymentId}`, state: "processing", currency, amountCents, method: null }),
    // It has nothing to add to the messages it sent.
    findPayment: () => Promise.resolve(null),
    closePage: () => Promise.resolve(),
    createRefund: ({ refundId, try: number, currency, amountCents }) =>
      Promise.resolve({ refundId, try: number, reference: `simulated-${refundId}-${number}`, state: "processing", currency, amountCents }),
    findRefund: () => Promise.resolve(null),
    sendEvidence: () => Promise.resolve(),
    listRecords: () => Promise.resolve(null),
    readMessage(headers, body) {
      const time = headers.get("X-Timestamp") ?? "";
      const signature = Buffer.from(headers.get("X-Signature") ?? "", "hex");
      const expected = createHmac("sha256", keyed("simulatedPayments")).update(time).update(body).digest();
      if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new ApiError("ACTION_FORBIDDEN");
      if (!(Math.abs(Date.now() - Number(time)) <= oldestMs)) throw new ApiError("ACTION_FORBIDDEN");
      const message = messageSchema.parse(JSON.parse(body.toString("utf8")));
      const about = { key: message.id, happenedAt: new Date(message.happenedAt) };
      if ("refund" in message) return { ...about, kind: "refund", report: message.refund };
      if ("dispute" in message) {
        const { answerBy, ...report } = message.dispute;
        return { ...about, kind: "dispute", report: { ...report, answerBy: answerBy === null ? null : new Date(answerBy) } };
      }
      const { id: paymentId, ...report } = message.payment;
      return { ...about, kind: "payment", report: { paymentId, ...report } };
    },
  };
}
