import "server-only";
import type { z } from "zod";
import type { askDraftRequestSchema, askTutorRequestSchema } from "../../contracts/assistant";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { log } from "../log";
import { traced } from "../tracing";
import { simulatedAi } from "./simulated";

/** A part of our own published material. Only its number, name and text go to a provider. */
export interface Piece {
  readonly number: number;
  readonly title: string;
  readonly text: string;
}

/** Everything that a provider ever gets. It has no field for who asks. */
export type AiRequest =
  | {
      readonly task: "answer";
      readonly question: string;
      readonly style: z.infer<typeof askTutorRequestSchema>["style"];
      readonly language: z.infer<typeof askTutorRequestSchema>["language"];
      /** What the student was looking at, and for a mistake the text of that question. */
      readonly place: string;
      readonly about: string | null;
      readonly pieces: readonly Piece[];
    }
  | { readonly task: "cards"; readonly text: string }
  | {
      readonly task: "draft";
      readonly kind: z.infer<typeof askDraftRequestSchema>["kind"];
      readonly subject: string;
      readonly instructions: string;
      readonly count: number | null;
      readonly pieces: readonly Piece[];
    };

/** A company, or its stand-in. It answers with text only: it has no way to act, and nothing in its answer is run. */
export interface AiProvider {
  readonly isSimulated: boolean;
  /** What one request can cost at most, in Hong Kong cents. This much is reserved before it is asked. */
  readonly mostCents: number;
  /** `reply` is not trusted: `askAi` checks its shape. */
  ask(request: AiRequest, signal: AbortSignal): Promise<{ readonly reply: unknown; readonly cents: number }>;
}

/** Null unless the server's settings allow it. No real provider is connected yet, so production has none. */
export function aiProvider(): AiProvider | null {
  const { APP_ENV, AI_ALLOWED, AI_PROVIDER, SIMULATED_AI } = readEnv(process.env);
  if (!AI_ALLOWED || !AI_PROVIDER || APP_ENV === "production") return null;
  return simulatedAi(SIMULATED_AI);
}

export function requireAi(): AiProvider {
  const provider = aiProvider();
  if (!provider) throw new ApiError("FEATURE_UNAVAILABLE");
  return provider;
}

const longestWait = 30_000;

/** Fails when the provider does, takes too long, or answers with something else than was asked for. Never call it inside a transaction. */
export async function askAi<Reply>(
  provider: AiProvider,
  request: AiRequest,
  schema: z.ZodType<Reply>,
  wait: number = longestWait,
): Promise<{ readonly reply: Reply; readonly cents: number }> {
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await traced("ai.ask", async () => {
      const tooLong = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("the AI took too long")), wait);
      });
      const { reply, cents } = await Promise.race([provider.ask(request, stop.signal), tooLong]);
      const read = schema.safeParse(reply);
      // The problem itself could quote the answer.
      if (!read.success) throw new Error("the AI answered in another shape");
      return { reply: read.data, cents: Math.max(0, cents) };
    });
  } catch (error) {
    log("warn", "ai.failed", {}, error);
    throw new ApiError("PROVIDER_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
