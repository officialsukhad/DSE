import "server-only";
import { z } from "zod";
import type { CacheStore } from "./store";

/** Longer than this, and the database is faster. */
const patienceMs = 300;

const replySchema = z.object({ result: z.string().nullable() });

/** Redis at Upstash, by web request, because Cloudflare cannot share a connection between requests. */
export function upstash(address: string, token: string): CacheStore {
  const run = async (...command: string[]): Promise<string | null> => {
    const response = await fetch(address, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      cache: "no-store",
      signal: AbortSignal.timeout(patienceMs),
    });
    if (!response.ok) throw new Error("The cache refused a command");
    return replySchema.parse(await response.json()).result;
  };
  return {
    read: (key) => run("GET", key),
    write: async (key, copy, milliseconds) => void (await run("SET", key, copy, "PX", String(milliseconds))),
  };
}
