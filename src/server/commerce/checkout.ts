import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { checkoutRequestSchema, paymentPageSchema } from "../../contracts/commerce";
import { linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { readEnv } from "../env";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { fingerprint } from "../identity/codes";
import type { Session } from "../identity/session";
import { keyed } from "../keyed";
import { paymentCompany } from "../payments/company";
import { closePages, savePage } from "../payments/records";
import { traced } from "../tracing";
import { quotedCart } from "./cart";
import { holdMinutes, isSelling, leastMinutesToPay, pageClosesEarlyMinutes } from "./rules";

type PaymentPage = z.infer<typeof paymentPageSchema>;

interface Started {
  readonly paymentId: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly locale: Locale;
  readonly closesAt: string;
  readonly url: string | null;
  readonly renews: boolean;
}

/**
 * Makes an unpaid order from exactly what the student saw, and opens its payment page. The same key gives the same
 * order, also when the price has changed since. If the company does not answer, the order stays, and the same key asks again.
 */
export async function checkOut(
  session: Session,
  { quote, locale }: z.infer<typeof checkoutRequestSchema>,
  typedKey: string,
): Promise<PaymentPage> {
  if (!isSelling()) throw new ApiError("FEATURE_UNAVAILABLE");
  const key = keyed("checkout", session.personId, typedKey);
  const mark = fingerprint(quote, locale);
  const { orderId, isRepeat } = await asSignedIn(session, async (transaction) => {
    const { rows: earlier } = await sql<{ id: string | null }>`select app.earlier_order(${key}, ${mark}) as id`.execute(transaction);
    if (earlier[0]!.id) return { orderId: earlier[0]!.id, isRepeat: true };
    const cart = await quotedCart(transaction, session.personId);
    if (!cart.isOpen) throw new ApiError("FEATURE_UNAVAILABLE");
    if (cart.basis === null || cart.quote !== quote) throw new ApiError("CONFLICT");
    // It locks what it sells, then compares the cart with `basis` once more.
    const { rows } = await sql<{ id: string }>`
      select app.place_order(${cart.basis}, ${locale}, ${key}, ${mark}, ${`${holdMinutes} minutes`}::interval) as id
    `.execute(transaction);
    return { orderId: rows[0]!.id, isRepeat: false };
  });
  return pageOf(session, orderId, isRepeat);
}

/** The payment page of an order that was made just now, or by the same request before. */
export async function pageOf(session: Session, orderId: string, isRepeat: boolean): Promise<PaymentPage> {
  if (!isRepeat) closeEndedPages(session);
  try {
    return await openPage(session, orderId);
  } catch (error) {
    // The first reply was lost and the order has moved on. The same request still gets the same page.
    const url = isRepeat && error instanceof ApiError && error.code === "CONFLICT" ? await lastPage(session, orderId) : null;
    if (url) return { orderId, url };
    throw error;
  }
}

/** The page where the student can pay for this order: the one that is open, or a new try. */
export async function openPage(session: Session, orderId: string): Promise<PaymentPage> {
  const company = paymentCompany();
  if (!company || !isSelling()) throw new ApiError("FEATURE_UNAVAILABLE");
  // Saved before the company hears of it, so that no payment can exist that we do not know.
  const started = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ payment: Started }>`
      select app.start_payment(${orderId}, ${company.name}, ${`${pageClosesEarlyMinutes} minutes`}::interval,
        ${`${leastMinutesToPay} minutes`}::interval) as payment
    `.execute(transaction);
    return rows[0]!.payment;
  });
  if (started.url) return { orderId, url: started.url };

  const { paymentId, orderNumber, amountCents, currency, locale, closesAt, renews } = started;
  const returnUrl = `${readEnv(process.env).APP_ORIGIN}${linkedPagePath(locale, "checkoutOrder", { orderId })}`;
  const page = await traced("payments.createPage", () =>
    company.createPage({ paymentId, orderNumber, amountCents, currency, locale, closesAt: new Date(closesAt), returnUrl, renews }),
  ).catch((error: unknown) => {
    // It may have been made all the same. Asking again with the same identifier gives that one.
    throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  });
  if (await savePage(paymentId, page)) return { orderId, url: page.url };
  afterReply("payment.closeFailed", () => closePages([page.reference]));
  throw new ApiError("CONFLICT");
}

export async function cancelOrder(session: Session, orderId: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.cancel_order(${orderId})`.execute(transaction));
  closeEndedPages(session);
}

export function closeEndedPages(session: Session): void {
  afterReply("payment.closeFailed", async () => {
    const { rows } = await asSignedIn(session, (transaction) =>
      sql<{ reference: string }>`select reference from app.pages_to_close() as reference`.execute(transaction),
    );
    await closePages(rows.map(({ reference }) => reference));
  });
}

async function lastPage(session: Session, orderId: string): Promise<string | null> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ pageUrl: string }>`
      select page_url from app.my_payments where order_id = ${orderId} and page_url is not null order by created_at desc, id desc limit 1
    `.execute(transaction),
  );
  return rows[0]?.pageUrl ?? null;
}
