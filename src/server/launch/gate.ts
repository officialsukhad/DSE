import "server-only";
import { sql, type QueryExecutorProvider } from "kysely";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";

/**
 * Whether the stage of the site closes anything here. In production it always does, so that a forgotten setting never opens
 * the shop. Every transaction of a person tells the database when it does not, and the database refuses what it closes.
 */
export function isLaunchEnforced(): boolean {
  const { APP_ENV, LAUNCH_GATE } = readEnv(process.env);
  return APP_ENV === "production" || LAUNCH_GATE === true;
}

/** For what is not a cart: refused before anything is written down. The database checks again when the payment starts. */
export async function requireMayBuy(database: QueryExecutorProvider, personId: string, kind: "subscription" | "gift" | "group"): Promise<void> {
  const { rows } = await sql<{ mayBuy: boolean }>`select app.may_buy(${personId}, '{}', ${kind}) as may_buy`.execute(database);
  if (!rows[0]!.mayBuy) throw new ApiError("FEATURE_UNAVAILABLE");
}

/** Nobody new can register while a Super admin has paused the site. Read for each request, never from a copy. */
export async function isLaunchPaused(database: QueryExecutorProvider): Promise<boolean> {
  if (!isLaunchEnforced()) return false;
  return (await sql<{ isPaused: boolean }>`select app.is_launch_paused() as is_paused`.execute(database)).rows[0]!.isPaused;
}
