import type { Locale } from "../../i18n/locales";
import { shownPrice } from "../catalogue/format";

export const shownCents = (locale: Locale, amountCents: number) => shownPrice(locale, { amountCents, currency: "HKD" });

/** What someone typed as Hong Kong dollars, in cents. Null for anything else, and for nothing. */
export function centsOf(text: string): number | null {
  return /^\s*\d{1,7}(\.\d{1,2})?\s*$/.test(text) ? Math.round(Number(text) * 100) : null;
}

export const dollarsOf = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
