import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { guarded } from "../companies/guarded";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { traced } from "../tracing";

/** The queue never carries anything about a person. It only says that there may be work. */
export interface Queue {
  /** Asks for a wake-up in this many seconds. */
  wake(seconds: number): Promise<void>;
  /** Throws `ACTION_FORBIDDEN` unless the message is from the queue, for this address, and not too old. */
  check(headers: Headers, body: Buffer): void;
}

/** The queue may repeat a wake-up that failed this often, a little later each time. The job itself has its own limit. */
const repeats = 3;

/** The two clocks can differ by this much. */
const toleranceSeconds = 5;

const claimsSchema = z.object({
  iss: z.literal("Upstash"),
  sub: z.string(),
  nbf: z.number(),
  exp: z.number(),
  body: z.string(),
});

/** Null when none is set. The server that made the change then does the work itself. */
export function queue(): Queue | null {
  const {
    APP_ORIGIN,
    QSTASH_URL = "https://qstash.upstash.io",
    QSTASH_TOKEN,
    QSTASH_CURRENT_SIGNING_KEY,
    QSTASH_NEXT_SIGNING_KEY,
  } = readEnv(process.env);
  if (!QSTASH_TOKEN) return null;
  const entrance = `${APP_ORIGIN}/api/v1/jobs`;
  return {
    wake: (seconds) =>
      guarded("queue", 4000, () => traced("jobs.wake", async () => {
        const response = await fetch(`${QSTASH_URL}/v2/publish/${entrance}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${QSTASH_TOKEN}`,
            "Content-Type": "application/json",
            "Upstash-Delay": `${seconds}s`,
            "Upstash-Retries": String(repeats),
          },
          body: "{}",
          cache: "no-store",
          signal: AbortSignal.timeout(3000),
        });
        if (!response.ok) throw new Error("The queue refused a message");
      })),
    check(headers, body) {
      const signature = headers.get("Upstash-Signature") ?? "";
      // They change the keys one after the other, so either may have signed it.
      const claims = [QSTASH_CURRENT_SIGNING_KEY!, QSTASH_NEXT_SIGNING_KEY!].map((key) => readSigned(signature, key)).find(Boolean);
      const now = Date.now() / 1000;
      const isGood =
        claims?.sub === entrance &&
        claims.nbf <= now + toleranceSeconds &&
        claims.exp > now - toleranceSeconds &&
        claims.body.replace(/=+$/, "") === createHash("sha256").update(body).digest("base64url");
      if (!isGood) throw new ApiError("ACTION_FORBIDDEN");
    },
  };
}

/** Reads a token only after its signature fits. It is always checked as HMAC-SHA256, whatever the token says it is. */
function readSigned(token: string, key: string): z.infer<typeof claimsSchema> | null {
  const [header = "", claims = "", signature = ""] = token.split(".");
  const expected = createHmac("sha256", key).update(`${header}.${claims}`).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return claimsSchema.safeParse(JSON.parse(Buffer.from(claims, "base64url").toString("utf8"))).data ?? null;
}
