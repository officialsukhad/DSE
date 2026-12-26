import "server-only";
import { isIPv6 } from "node:net";

/**
 * The visitor's network, for counting attempts. Never store or log it.
 * Cloudflare sets this header itself. Never read `X-Forwarded-For`, which can hold what a visitor sent.
 */
export function networkOf(headers: Headers): string {
  const address = headers.get("CF-Connecting-IP")?.trim().toLowerCase();
  // Local servers have no Cloudflare in front, so everyone shares one count.
  if (!address) return "unknown";
  if (!isIPv6(address) || address.includes(".")) return address;
  // One home or phone holds a whole /64, so its owner could pick a new address for every try.
  const [start = "", end] = address.split("::");
  const before = start === "" ? [] : start.split(":");
  const after = end ? end.split(":") : [];
  const groups = end === undefined ? before : [...before, ...Array<string>(8 - before.length - after.length).fill("0"), ...after];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
