import "server-only";
import { ApiError } from "../http/api-error";
import { traced } from "../tracing";
import { attemptsInPostgres } from "./postgres";

export interface AttemptCount {
  /** Hashed with a server secret. Never a readable email, phone or address. */
  readonly key: string;
  readonly most: number;
  /** When the count starts again, if this is its first attempt. */
  readonly endsAt: Date;
}

/**
 * Keeps the counts, shared by every copy of the server. If it cannot answer, it must throw, never allow:
 * a limit that opens when it breaks protects nobody.
 */
export interface AttemptStore {
  /**
   * Adds one to every count, or to none if any is full.
   * Returns the seconds to wait if one is full, and otherwise whether this attempt filled one.
   */
  take(counts: readonly AttemptCount[]): Promise<{ readonly waitSeconds: number } | { readonly isLast: boolean }>;
  /** Takes one attempt off again. */
  giveBack(counts: readonly AttemptCount[]): Promise<void>;
  /** Starts them again from nothing. */
  clear(counts: readonly AttemptCount[]): Promise<void>;
}

const store: AttemptStore = attemptsInPostgres;

/** Throws `RATE_LIMITED`, with the wait, if any count is full. */
async function take(counts: readonly AttemptCount[]): Promise<boolean> {
  const result = await traced("limits.take", () => store.take(counts));
  if ("waitSeconds" in result) throw new ApiError("RATE_LIMITED", { retryAfterSeconds: result.waitSeconds });
  return result.isLast;
}

const isWrongGuess = (error: unknown) =>
  error instanceof ApiError && (error.code === "SIGN_IN_FAILED" || error.code === "CODE_INVALID");

/**
 * Limits wrong guesses. Each one is counted before it is checked, so that many at once cannot slip past,
 * and a right one is given back.
 */
export async function limitGuesses<Result>(
  counts: readonly AttemptCount[],
  guess: () => Promise<Result>,
  whenUsedUp?: () => void,
): Promise<Result> {
  const isLast = await take(counts);
  let result: Result;
  try {
    result = await guess();
  } catch (error) {
    if (!isWrongGuess(error)) await store.giveBack(counts);
    else if (isLast) whenUsedUp?.();
    throw error;
  }
  await store.giveBack(counts);
  return result;
}

/**
 * Limits something that may happen only so often, such as sending a code. It is given back if it did not happen:
 * the work failed, or `happened` says so of its result.
 */
export async function limitUses<Result>(
  counts: readonly AttemptCount[],
  work: () => Promise<Result>,
  happened: (result: Result) => boolean = () => true,
): Promise<Result> {
  await take(counts);
  let result: Result;
  try {
    result = await work();
  } catch (error) {
    await store.giveBack(counts);
    throw error;
  }
  if (!happened(result)) await store.giveBack(counts);
  return result;
}

export const clearAttempts = (counts: readonly AttemptCount[]) => store.clear(counts);
