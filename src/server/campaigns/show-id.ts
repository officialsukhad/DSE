import "server-only";
import { randomBytes } from "node:crypto";
import { keyed } from "../keyed";

/** How long a banner on an open page can still be counted. */
const lastMinutes = 24 * 60;
const start = Date.UTC(2026, 0, 1);
const minutesNow = () => Math.floor((Date.now() - start) / 60_000);
const lengths = { serial: 5, minute: 6, random: 8, sign: 11 };
const signOf = (text: string) => keyed("bannerShowing", text).slice(0, lengths.sign);

/**
 * Names one showing of one banner. It carries the banner, the time and our signature, so that asking for banners
 * saves nothing, and nobody can count showings that never were.
 */
export function newShowId(serial: number): string {
  const text = [serial.toString(16).padStart(lengths.serial, "0"), minutesNow().toString(16).padStart(lengths.minute, "0"), randomBytes(lengths.random / 2).toString("hex")].join("");
  const all = text + signOf(text);
  // The form of an identifier that says nothing about how it was made: version 8.
  return [all.slice(0, 8), all.slice(8, 12), `8${all.slice(12, 15)}`, `8${all.slice(15, 18)}`, all.slice(18)].join("-");
}

/** The banner of a showing. Null if this server did not make it, or not in the last day. */
export function serialOf(showId: string): number | null {
  const digits = showId.toLowerCase().replaceAll("-", "");
  const all = digits.slice(0, 12) + digits.slice(13, 16) + digits.slice(17);
  const text = all.slice(0, -lengths.sign);
  if (digits[12] !== "8" || digits[16] !== "8" || signOf(text) !== all.slice(-lengths.sign)) return null;
  const age = minutesNow() - parseInt(text.slice(lengths.serial, lengths.serial + lengths.minute), 16);
  return age >= 0 && age <= lastMinutes ? parseInt(text.slice(0, lengths.serial), 16) : null;
}
