import "server-only";
import { ApiError } from "../http/api-error";
import { log } from "../log";

/**
 * Leaves a company alone for a while when it keeps failing, so that a broken one slows nobody down and does not get all
 * our tries at once when it comes back. After the pause, one call at a time finds out whether it works again.
 *
 * Each server counts for itself. A new one starts at zero.
 */

/** The company answered, and said no to this one request. It works, so this does not count as a failure. */
export class CompanyRefused extends Error {}

/** Nobody asked the company, because it kept failing. What needs it can wait this long without a lost try. */
export class CompanyPaused extends ApiError {
  constructor(readonly seconds: number) {
    super("PROVIDER_UNAVAILABLE");
  }
}

export type GuardedCompany = "email" | "files" | "payments" | "queue" | "videos";

const failuresInARow = 5;
const shortestPauseMs = 30_000;
const longestPauseMs = 5 * 60_000;

interface Watch {
  failures: number;
  pauseMs: number;
  pausedUntil: number;
  /** Someone is finding out whether it works again. */
  isTrying: boolean;
}
const watches = new Map<GuardedCompany, Watch>();

function watchOf(company: GuardedCompany): Watch {
  const watch = watches.get(company) ?? { failures: 0, pauseMs: 0, pausedUntil: 0, isTrying: false };
  watches.set(company, watch);
  return watch;
}

/** The next call goes through. For staff who press "check now" after they changed something. */
export function forgetFailures(company: GuardedCompany): void {
  watches.delete(company);
}

/** Every call needs an end. A call that is given up may still have worked, so whoever asked has to find out later. */
export async function guarded<Result>(company: GuardedCompany, patienceMs: number, work: () => Promise<Result>): Promise<Result> {
  const watch = watchOf(company);
  const isPaused = watch.pauseMs > 0;
  if (isPaused && (watch.isTrying || Date.now() < watch.pausedUntil)) {
    throw new CompanyPaused(Math.max(1, Math.ceil((watch.pausedUntil - Date.now()) / 1000)));
  }
  if (isPaused) watch.isTrying = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("A company took too long")), patienceMs);
  });
  try {
    const result = await Promise.race([work(), tooLate]);
    worked(company, watch);
    return result;
  } catch (error) {
    // Our own words, such as "not found", also mean that it answered.
    if (error instanceof CompanyRefused || (error instanceof ApiError && error.code !== "PROVIDER_UNAVAILABLE")) worked(company, watch);
    else failed(company, watch, isPaused);
    throw error;
  } finally {
    clearTimeout(timer);
    if (isPaused) watch.isTrying = false;
  }
}

function worked(company: GuardedCompany, watch: Watch): void {
  if (watch.pauseMs > 0) log("info", "company.back", { reason: company });
  watch.failures = 0;
  watch.pauseMs = 0;
}

function failed(company: GuardedCompany, watch: Watch, wasTry: boolean): void {
  watch.failures += 1;
  // Calls that started before the pause and fail during it change nothing.
  if (watch.pauseMs > 0 ? !wasTry : watch.failures < failuresInARow) return;
  watch.pauseMs = Math.min(longestPauseMs, Math.max(shortestPauseMs, watch.pauseMs * 2));
  watch.pausedUntil = Date.now() + watch.pauseMs;
  log("warn", "company.paused", { reason: company });
}

/** The same company, with these of its calls guarded. The others ask nobody, such as reading a signature. */
export function guardedCompany<Company extends object>(name: GuardedCompany, patienceMs: number, company: Company, calls: readonly (keyof Company)[]): Company {
  const changed = calls.map((call) => {
    const original = company[call] as (...given: unknown[]) => Promise<unknown>;
    return [call, (...given: unknown[]) => guarded(name, patienceMs, () => original.apply(company, given))] as const;
  });
  return { ...company, ...Object.fromEntries(changed) } as Company;
}
