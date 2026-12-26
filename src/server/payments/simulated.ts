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

const messageSchema = z.strictObject({
  id: z.string().min(1).max(100),
  happenedAt: z.iso.datetime(),
  payment: z.strictObject({
    id: z.uuid(),
    reference: z.string().min(1).max(100),
    state: z.enum(paymentStates),
    currency: z.string().regex(/^[A-Z]{3}$/),
    amountCents: z.int().min(1).max(2_000_000_000),
    method: z.enum(paymentMethods).nullable(),
  }),
});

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
    // It has nothing to add to the messages it sent.
    findPayment: () => Promise.resolve(null),
    closePage: () => Promise.resolve(),
    readMessage(headers, body) {
      const time = headers.get("X-Timestamp") ?? "";
      const signature = Buffer.from(headers.get("X-Signature") ?? "", "hex");
      const expected = createHmac("sha256", keyed("simulatedPayments")).update(time).update(body).digest();
      if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new ApiError("ACTION_FORBIDDEN");
      if (!(Math.abs(Date.now() - Number(time)) <= oldestMs)) throw new ApiError("ACTION_FORBIDDEN");
      const { id, happenedAt, payment } = messageSchema.parse(JSON.parse(body.toString("utf8")));
      const { id: paymentId, ...report } = payment;
      return { key: id, happenedAt: new Date(happenedAt), report: { paymentId, ...report } };
    },
  };
}
