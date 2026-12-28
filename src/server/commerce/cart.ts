import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  maximumForLater,
  maximumInCart,
  type Cart,
  type cartItemRequestSchema,
  type CartItem,
  type CartProblem,
} from "../../contracts/commerce";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import type { Session } from "../identity/session";
import { keyed } from "../keyed";
import { allowReferrals, isSelling, methodsOffered } from "./rules";

type Text = Readonly<Record<Locale, string>>;

/** The cart as `app.cart_of` gives it: every price and problem is already worked out. */
interface SavedCart {
  readonly items: readonly SavedItem[];
  readonly later: readonly SavedItem[];
  readonly hiddenCount: number;
  readonly coupon: Cart["coupon"];
  readonly refundTerms: number | null;
  readonly unpaidOrderId: string | null;
  /** What the student agrees to by buying. Null when nothing can be bought. */
  readonly basis: string | null;
}

type SavedItem = Pick<
  CartItem,
  "courseId" | "slug" | "type" | "artwork" | "accessDays" | "priceCents" | "discountCents" | "separateCents"
> & { readonly title: Text; readonly parts: readonly SavedPart[]; readonly problems: readonly CartProblem[] };

type SavedPart = Pick<CartItem["parts"][number], "courseId" | "isOwned" | "chosenBatchId"> & {
  readonly title: Text;
  readonly batches: readonly (Omit<CartItem["parts"][number]["batches"][number], "title" | "timetable"> & {
    readonly title: Text;
    readonly timetable: Text;
  })[];
};

/** Only this server can make or recognise one, and only for this student. */
const quoteOf = (personId: string, basis: string) => keyed("quote", personId, basis);

async function savedCart(transaction: Transaction<PersonTables>): Promise<SavedCart> {
  await allowReferrals(transaction);
  const { rows } = await sql<{ cart: SavedCart }>`select app.my_cart() as cart`.execute(transaction);
  return rows[0]!.cart;
}

/** Whether this student can buy what is in the cart now. The stage of the launch can close it, for everybody or for all but a few. */
async function isOpenFor(transaction: Transaction<PersonTables>, personId: string, { items, refundTerms }: SavedCart): Promise<boolean> {
  if (!isSelling() || refundTerms === null) return false;
  const { rows } = await sql<{ mayBuy: boolean }>`select app.may_buy(${personId}, ${items.map(({ courseId }) => courseId)}::uuid[], 'course') as may_buy`.execute(transaction);
  return rows[0]!.mayBuy;
}

/** What a checkout compares with what the student saw. */
export async function quotedCart(transaction: Transaction<PersonTables>, personId: string) {
  const cart = await savedCart(transaction);
  const { basis } = cart;
  return { basis, isOpen: await isOpenFor(transaction, personId, cart), quote: basis === null ? null : quoteOf(personId, basis) };
}

const toItem =
  (locale: Locale) =>
  (item: SavedItem): CartItem => ({
    courseId: item.courseId,
    slug: item.slug,
    title: item.title[locale],
    type: item.type,
    artwork: item.artwork,
    accessDays: item.accessDays,
    priceCents: item.priceCents,
    discountCents: item.discountCents,
    separateCents: item.separateCents,
    parts: item.parts.map((part) => ({
      courseId: part.courseId,
      title: part.title[locale],
      isOwned: part.isOwned,
      batches: part.batches.map((batch) => ({
        id: batch.id,
        title: batch.title[locale],
        timetable: batch.timetable[locale],
        startsAt: new Date(batch.startsAt).toISOString(),
        enrolmentClosesAt: new Date(batch.enrolmentClosesAt).toISOString(),
        placesLeft: batch.placesLeft,
      })),
      chosenBatchId: part.chosenBatchId,
    })),
    problems: [...item.problems],
  });

async function cartFor(transaction: Transaction<PersonTables>, personId: string, locale: Locale): Promise<Cart> {
  const saved = await savedCart(transaction);
  const items = saved.items.map(toItem(locale));
  const sum = (field: "priceCents" | "discountCents") => items.reduce((total, item) => total + item[field], 0);
  const subtotalCents = sum("priceCents");
  const discountCents = sum("discountCents");
  const isOpen = await isOpenFor(transaction, personId, saved);
  return {
    items,
    later: saved.later.map(toItem(locale)),
    hiddenCount: saved.hiddenCount,
    coupon: saved.coupon,
    currency: "HKD",
    subtotalCents,
    discountCents,
    totalCents: subtotalCents - discountCents,
    quote: isOpen && saved.basis !== null ? quoteOf(personId, saved.basis) : null,
    checkout: { isOpen, methods: isOpen ? methodsOffered() : [] },
    unpaidOrderId: saved.unpaidOrderId,
  };
}

export const readCart = (session: Session, locale: Locale): Promise<Cart> =>
  asSignedIn(session, (transaction) => cartFor(transaction, session.personId, locale));

/** Changes the cart, and reads it again in the same transaction. */
const change = (session: Session, locale: Locale, work: (transaction: Transaction<PersonTables>) => Promise<unknown>): Promise<Cart> =>
  asSignedIn(session, async (transaction) => {
    await work(transaction);
    return cartFor(transaction, session.personId, locale);
  });

/** Adds a course, moves it between the lists, or changes its batches. */
export const saveItem = (
  session: Session,
  courseId: string,
  { list, batches }: z.infer<typeof cartItemRequestSchema>,
  locale: Locale,
): Promise<Cart> =>
  change(session, locale, (transaction) =>
    sql`select app.save_cart_item(${courseId}, ${list}, ${JSON.stringify(batches)}::jsonb, ${list === "items" ? maximumInCart : maximumForLater}::integer)`.execute(
      transaction,
    ),
  );

/** Works for a hidden course too, and for one that was never there. */
export const removeItem = (session: Session, courseId: string, locale: Locale): Promise<Cart> =>
  change(session, locale, (transaction) => sql`select app.remove_cart_item(${courseId})`.execute(transaction));

/** Null takes it off. A code that does not work stays, with its problem. */
export const saveCoupon = (session: Session, code: string | null, locale: Locale): Promise<Cart> =>
  change(session, locale, (transaction) => sql`select app.save_cart_coupon(${code})`.execute(transaction));
