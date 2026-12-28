import "server-only";
import { isIPv6 } from "node:net";
import { readEnv } from "../env";

/**
 * The visitor's network, for counting attempts. Never store or log it.
 * `VISITOR_ADDRESS_HEADER` names the header that the hosting sets itself. Never read `X-Forwarded-For`, which can hold what a
 * visitor sent.
 */
export function networkOf(headers: Headers): string {
  const { VISITOR_ADDRESS_HEADER } = readEnv(process.env);
  const address = VISITOR_ADDRESS_HEADER && headers.get(VISITOR_ADDRESS_HEADER)?.trim().toLowerCase();
  // Nothing stands in front of a local server, so everyone shares one count there.
  if (!address) return "unknown";
  if (!isIPv6(address) || address.includes(".")) return address;
  // One home or phone holds a whole /64, so its owner could pick a new address for every try.
  const [start = "", end] = address.split("::");
  const before = start === "" ? [] : start.split(":");
  const after = end ? end.split(":") : [];
  const groups = end === undefined ? before : [...before, ...Array<string>(8 - before.length - after.length).fill("0"), ...after];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
