import "server-only";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import type { z } from "zod";
import { asVisitor } from "../database/access";
import { readEnv } from "../env";
import { afterReply } from "../http/after-reply";
import { log } from "../log";
import { countCacheRead } from "../monitoring/figures";
import { traced } from "../tracing";
import { cacheStore, type CacheStore } from "./store";

/** Raise this when the shape or meaning of a cached reply changes. */
const format = 2;
const longestMs = 5 * 60 * 1000;
/** After a failure, the cache is left alone for a while, so that a broken one does not slow every request. */
const pauseMs = 30 * 1000;
let pausedUntil = 0;

/**
 * Keeps a public reply for a few minutes. Only for what every visitor sees alike: never pass anything about a person.
 *
 * The key holds everything that was asked, the language included, and the publication version, which
 * changes with every publication, withdrawal and scheduled time. It is read before the data, so a copy may be newer
 * than its key says, never older.
 */
export function cached<Asked extends unknown[], Reply>(
  kind: string,
  schema: z.ZodType<Reply>,
  read: (...asked: Asked) => Promise<Reply>,
): (...asked: Asked) => Promise<Reply> {
  return async (...asked) => {
    const store = Date.now() < pausedUntil ? undefined : cacheStore();
    if (!store) return read(...asked);
    const { version, nextChangeMs } = await publicationNow();
    const filters = createHash("sha256").update(JSON.stringify(asked)).digest("hex");
    const key = ["dse", readEnv(process.env).APP_ENV, format, kind, filters, version].join(":");
    const copy = await readCopy(store, key, schema);
    countCacheRead(copy !== undefined);
    if (copy !== undefined) return copy;
    const reply = await read(...asked);
    const lifeMs = Math.floor(Math.min(longestMs, nextChangeMs ?? longestMs));
    if (lifeMs > 0) {
      afterReply("cache.failed", () => ignoringFailure(() => store.write(key, JSON.stringify(reply), lifeMs)));
    }
    return reply;
  };
}

async function publicationNow(): Promise<{ version: string; nextChangeMs: number | null }> {
  const { rows } = await asVisitor((database) =>
    sql<{ version: string; nextChangeMs: number | null }>`select version, next_change_ms from app.publication_now()`.execute(database),
  );
  return rows[0]!;
}

/** Undefined when there is no copy, or none that can be used. */
async function readCopy<Reply>(store: CacheStore, key: string, schema: z.ZodType<Reply>): Promise<Reply | undefined> {
  return ignoringFailure(async () => {
    const copy = await store.read(key);
    return copy === null ? undefined : schema.parse(JSON.parse(copy));
  });
}

async function ignoringFailure<Result>(work: () => Promise<Result>): Promise<Result | undefined> {
  try {
    return await traced("cache.call", work);
  } catch (error) {
    pausedUntil = Date.now() + pauseMs;
    log("warn", "cache.failed", {}, error);
    return undefined;
  }
}
