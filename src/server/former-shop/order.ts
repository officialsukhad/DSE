import "server-only";
import type { sourcePaymentStates } from "../../contracts/migration";

type Payment = (typeof sourcePaymentStates)[number];

/** An order as our database takes it. A file and the shop itself give the same one. */
export interface ReadOrder {
  readonly sourceId: string | null;
  readonly number: string;
  readonly paidAt: string | null;
  readonly payment: Payment;
  readonly currency: string | null;
  readonly paidCents: number | null;
  readonly refundedCents: number | null;
  readonly email: string | null;
  /** Never what the note says. */
  readonly hasNote: boolean;
  readonly isTest: boolean;
  /** Something in it cannot be right. The order is shown and never imported. */
  readonly isInvalid: boolean;
  /** Its words and its amounts say different things. */
  readonly amountsDiffer: boolean;
  readonly lines: readonly ReadLine[];
}

interface ReadLine {
  /** The SKU and the name together, because a shop can use one SKU again for something else. */
  readonly key: string;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly sku: string | null;
  readonly title: string;
  readonly variant: string | null;
  readonly quantity: number;
}

export interface RawOrder {
  readonly id: string;
  readonly number: string;
  readonly paidAt: string;
  /** The shop's word, such as `partially_refunded`. */
  readonly state: string;
  readonly isCancelled: boolean;
  readonly isTest: boolean;
  readonly currency: string;
  readonly total: string;
  readonly refunded: string;
  readonly products: readonly { readonly name: string; readonly sku: string; readonly quantity: number; readonly productId?: string | null; readonly variantId?: string | null; readonly variant?: string | null }[];
  /** It has more products than were read. */
  readonly isCut: boolean;
  readonly email: string;
  readonly hasNote: boolean;
}

/** As many as the agreement lets an order have. */
const mostLines = 100;
const mostOfOne = 10_000;
/** The agreement's limit for one amount. */
const mostCents = 2_000_000_00;

/** Cut between two signs and never inside one, because the database refuses half a sign. */
const oneLine = (text: string, most: number) => [...text.toWellFormed().replace(/[\s\p{Cc}]+/gu, " ").trim()].slice(0, most).join("");

/** `630.00` is 63000 and `630` is too, in every currency. Null if it is not such an amount, or has more than two decimals. */
export function toCents(amount: string): number | null {
  const found = /^(\d{1,12})(?:\.(\d{1,4}))?$/.exec(amount.trim());
  if (!found) return null;
  const decimals = (found[2] ?? "").padEnd(2, "0");
  if (/[1-9]/.test(decimals.slice(2))) return null;
  const cents = Number(found[1]! + decimals.slice(0, 2));
  return cents <= mostCents ? cents : null;
}

function paymentOf(state: string, isCancelled: boolean, isPaidAtKnown: boolean, paid: number, refunded: number): Payment {
  switch (state) {
    case "paid":
    case "partially_refunded":
    case "refunded":
      if (refunded > 0 && refunded >= paid || state === "refunded") return "refunded";
      if (isCancelled) return "cancelled";
      if (!isPaidAtKnown) return "unknown";
      return refunded > 0 || state === "partially_refunded" ? "partlyRefunded" : "paid";
    case "pending":
    case "authorized":
    case "expired":
      return isCancelled ? "cancelled" : "pending";
    case "voided":
      return "cancelled";
    // Such as `partially_paid`, or a word that Shopify adds one day. A person decides.
    default:
      return isCancelled ? "cancelled" : "unknown";
  }
}

export function toOrder(raw: RawOrder): ReadOrder {
  const [paid, refunded] = [toCents(raw.total), toCents(raw.refunded || "0")];
  const time = raw.paidAt === "" ? null : new Date(raw.paidAt);
  const isTimeWrong = time !== null && Number.isNaN(time.getTime());
  const currency = /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : null;
  const number = oneLine(raw.number, 50);
  const isIdRight = /^\d{1,30}$/.test(raw.id);
  const lines = raw.products.flatMap(({ name, sku: typedSku, quantity, productId = null, variantId = null, variant = null }) => {
    const [title, sku] = [oneLine(name, 250), oneLine(typedSku, 250) || null];
    if (!title || !Number.isInteger(quantity) || quantity < 1 || quantity > mostOfOne) return [];
    return [{ key: `${sku ?? ""}\n${title.normalize("NFKC").toLowerCase()}`, productId, variantId, sku, title, variant: variant && oneLine(variant, 250) ? oneLine(variant, 250) : null, quantity }];
  });
  // A line of zero was taken out of the order before it was paid.
  const hasWrongLine = raw.products.filter(({ quantity }) => quantity !== 0).length !== lines.length;
  const state = raw.state.trim().toLowerCase().replaceAll(" ", "_");
  const payment = paymentOf(state, raw.isCancelled, time !== null, paid ?? 0, refunded ?? 0);
  const email = raw.email.trim().toLowerCase();
  return {
    sourceId: isIdRight ? raw.id : null,
    number: number || "?",
    paidAt: time && !isTimeWrong ? time.toISOString() : null,
    payment,
    currency,
    paidCents: paid,
    refundedCents: refunded,
    email: /^[^\s@]+@[^\s@]+$/.test(email) && email.length <= 254 ? email : null,
    hasNote: raw.hasNote,
    isTest: raw.isTest,
    isInvalid: !number || (raw.id !== "" && !isIdRight) || isTimeWrong || currency === null || paid === null || refunded === null || lines.length === 0 || lines.length > mostLines || hasWrongLine || raw.isCut,
    amountsDiffer: paid !== null && refunded !== null && (refunded > paid || (state === "paid" && refunded > 0) || (state === "partially_refunded" && (refunded === 0 || refunded >= paid)) || (state === "refunded" && refunded < paid)),
    lines: lines.slice(0, mostLines),
  };
}
