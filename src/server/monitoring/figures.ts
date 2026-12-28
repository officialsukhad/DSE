import "server-only";
import { sql } from "kysely";
import type { ErrorCode } from "../../contracts/errors";
import { asVisitor, databaseUsedAt } from "../database/access";
import { readEnv } from "../env";
import { afterReply } from "../http/after-reply";
import { wakeJobs } from "../jobs/run";
import { log } from "../log";

/**
 * Counts how requests go, in this server's memory, and adds it up in the database about once a minute. It goes along with
 * a request that has just used the database, so it never wakes one that sleeps. What a server had counted when it stops
 * is lost. It never holds an address that was asked for, a person or a message.
 */

/** The same groups of times as `app.time_bounds()`. A test compares them. */
export const timeBounds = [25, 50, 75, 100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000, 3000, 5000, 10_000, 30_000] as const;

const everyMs = 60_000;
/** The database is awake for much longer than this after a query. */
const awakeMs = 5000;

/** The pages that sell a course. The target of the brief is about these. */
const catalogueReads: ReadonlySet<string> = new Set(["GET /api/v1/courses", "GET /api/v1/courses/[slug]", "GET /api/v1/courses/[slug]/related", "GET /api/v1/catalogue/options", "GET /api/v1/search", "GET /api/v1/tutors", "GET /api/v1/batches"]);
/** A payment, a file, a password or an import takes as long as it takes. */
const notOrdinary = /^\/api\/v1\/(auth|account|checkout|orders|payment-messages|video-messages|jobs|files|videos|exports|question-imports|settlements|migration|subscriptions|gifts|course-groups|ai-|data-requests)/;
const answerSave = "PUT /api/v1/attempts/[id]/answers/[partId]";
/** Ours, or a company's. Everything else is an answer that was meant. */
const ourFault: ReadonlySet<ErrorCode | undefined> = new Set<ErrorCode | undefined>(["INTERNAL", "TIMEOUT", "PROVIDER_UNAVAILABLE"]);

const nothing = () => ({ reads: Array.from({ length: timeBounds.length + 1 }, () => 0), saves: Array.from({ length: timeBounds.length + 1 }, () => 0), requests: 0, errors: 0, cacheHits: 0, cacheMisses: 0, lostAnswers: 0 });
let counted = nothing();
let addedAt = 0;

function groupOf(durationMs: number): number {
  const found = timeBounds.findIndex((bound) => durationMs < bound);
  return found === -1 ? timeBounds.length : found;
}

/** After every request to `/api/v1`. */
export function countRequest(route: string, durationMs: number, errorCode: ErrorCode | undefined): void {
  const [method = "", path = ""] = route.split(" ");
  const isFault = ourFault.has(errorCode);
  counted.requests += 1;
  if (isFault) counted.errors += 1;
  if (isFault && route === answerSave) counted.lostAnswers += 1;
  if (catalogueReads.has(route)) counted.reads[groupOf(durationMs)]! += 1;
  else if (method !== "GET" && method !== "HEAD" && !notOrdinary.test(path)) counted.saves[groupOf(durationMs)]! += 1;
  if (isMeasuring() && Date.now() - addedAt >= everyMs && Date.now() - databaseUsedAt() < awakeMs) {
    addedAt = Date.now();
    afterReply("monitoring.failed", addFigures);
  }
}

export function countCacheRead(isHit: boolean): void {
  if (isHit) counted.cacheHits += 1;
  else counted.cacheMisses += 1;
}

function isMeasuring(): boolean {
  if (!process.env.DATABASE_URL) return false;
  return readEnv(process.env).SITE_FIGURES !== false;
}

/** Adds up what was counted, then looks at every figure if no other server did in this minute. */
export async function addFigures(): Promise<void> {
  const taken = counted;
  counted = nothing();
  const isTold = await asVisitor(async (database) => {
    await sql`select app.add_figures(${JSON.stringify(taken)}::jsonb)`.execute(database);
    return (await sql<{ isTold: boolean }>`select app.measure_site() as is_told`.execute(database)).rows[0]!.isTold;
  });
  if (!isTold) return;
  log("error", "monitoring.alert");
  await wakeJobs();
}
