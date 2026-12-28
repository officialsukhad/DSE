import "server-only";
import { isIPv4, isIPv6 } from "node:net";
import { readEnv } from "../env";
import { log } from "../log";

/** How long the log stays quiet after it said that the hosting gives no address. */
const quietMs = 10 * 60 * 1000;
let toldAt = -Infinity;

/**
 * The visitor's network, for counting attempts. Never store or log it.
 * `VISITOR_ADDRESS_HEADER` names the header that the hosting sets itself. Never read `X-Forwarded-For`, which can hold what a
 * visitor sent.
 */
export function networkOf(headers: Headers): string {
  const { VISITOR_ADDRESS_HEADER } = readEnv(process.env);
  // Nothing stands in front of a local server, so everyone shares one count there.
  if (!VISITOR_ADDRESS_HEADER) return "unknown";
  const address = addressIn(headers.get(VISITOR_ADDRESS_HEADER) ?? "");
  if (address) return isIPv4(address) ? address : homeOf(address);
  // Sharing one count is strict but safe. A count for each odd value would let anyone start again with every try.
  if (Date.now() - toldAt > quietMs) {
    toldAt = Date.now();
    log("warn", "limits.noVisitorAddress");
  }
  return "unknown";
}

/** The address alone. Some hostings write a port after it, which is new for every connection. */
function addressIn(value: string): string | null {
  const text = value.trim().toLowerCase();
  const inBrackets = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text)?.[1];
  const found = [inBrackets ?? text, text.replace(/:\d{1,5}$/, "")].find((one) => isIPv4(one) || isIPv6(one));
  // An IPv4 address can come in the clothes of an IPv6 one.
  const inside = found && /^::ffff:([\d.]+)$/.exec(found)?.[1];
  return inside || (found ?? null);
}

/** One home or phone holds a whole /64, so its owner could pick a new address for every try. */
function homeOf(address: string): string {
  const [start = "", end] = address.split("::");
  const before = start === "" ? [] : start.split(":");
  const after = end ? end.split(":") : [];
  const groups = end === undefined ? before : [...before, ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
