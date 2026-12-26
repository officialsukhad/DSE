import { createHmac, randomUUID } from "node:crypto";

/**
 * Plays the made-up payment company. Give it the address of the payment page that our server gave the browser, and it
 * sends our server a correctly signed message about that payment. No money moves, and nothing here is a real company.
 */
export interface SimulatedMessage {
  readonly id: string;
  readonly happenedAt: string;
  readonly payment: {
    readonly id: string;
    readonly reference: string;
    readonly state: SimulatedState;
    readonly currency: string;
    readonly amountCents: number;
    readonly method: string | null;
  };
}

export const simulatedStates = ["processing", "paid", "failed", "cancelled", "expired"] as const;
export type SimulatedState = (typeof simulatedStates)[number] | "pending";

/** What the page is about. The browser is sent to `returnUrl` afterwards, whatever happened. */
export function readPaymentPage(address: string) {
  const url = new URL(address);
  if (url.origin !== "https://payments.example.invalid") throw new Error("This is not a page of the made-up payment service");
  const { searchParams } = url;
  return {
    paymentId: url.pathname.split("/").at(-1)!,
    orderNumber: searchParams.get("order")!,
    amountCents: Number(searchParams.get("amount")),
    currency: searchParams.get("currency")!,
    returnUrl: searchParams.get("return")!,
  };
}

/** `changes` make a message that is wrong in some way, such as another amount. */
export function messageAbout(address: string, state: SimulatedState, changes: Partial<SimulatedMessage["payment"]> = {}): SimulatedMessage {
  const { paymentId, amountCents, currency } = readPaymentPage(address);
  return {
    id: `made-up-${randomUUID()}`,
    happenedAt: new Date().toISOString(),
    payment: { id: paymentId, reference: `simulated-${paymentId}`, state, currency, amountCents, method: "fps", ...changes },
  };
}

/** The headers that prove it. `authSecret` is the `AUTH_SECRET` of the server that will read it. */
export function signatureOf(body: string, authSecret: string, at = Date.now()): Record<string, string> {
  const key = createHmac("sha256", authSecret).update(JSON.stringify(["simulatedPayments"])).digest("hex");
  const signature = createHmac("sha256", key).update(`${at}${body}`).digest("hex");
  return { "Content-Type": "application/json", "X-Timestamp": String(at), "X-Signature": signature };
}

/** Sends it to a running server, such as `http://localhost:3000`. */
export async function sendPaymentMessage(origin: string, authSecret: string, message: SimulatedMessage): Promise<Response> {
  const body = JSON.stringify(message);
  return fetch(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, authSecret) });
}
