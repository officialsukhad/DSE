import "server-only";
import { sql } from "kysely";
import { asVisitor } from "../database/access";
import { readEnv } from "../env";
import { ApiError } from "./api-error";

/**
 * What still works while the site is only to read, as the agreement lists it: signing in and out, keeping an account
 * safe, work that was begun, progress of lessons, messages of companies, and the setting itself.
 */
const stillAllowed: readonly RegExp[] = [
  /^\/auth\/(?!register)/,
  /^\/account\/(confirm-password|password|second-step|devices|terms)(\/|$)/,
  /^\/attempts\/\[id\]\//,
  /^\/game-attempts\/\[id\]\//,
  /^\/tasks\/\[id\]\//,
  /^\/playbacks\//,
  /^\/my-courses\/\[courseId\]\/lessons\//,
  /^\/documents\/\[id\]\/place$/,
  // A picture for work that was begun. A file that nothing uses goes away by itself.
  /^\/files(\/|$)/,
  /^\/site-settings$/,
  // What is needed just when something goes wrong.
  /^\/launch\/pause$/,
  /^\/alerts\/\[id\]\/actions$/,
  /^\/alert-recipients$/,
  /^\/releases\/\[id\]\/reviews$/,
  /^\/migration-batches\/\[id\]\/pause$/,
];

/** `route` is the method and the pattern that the handler gives, such as `POST /api/v1/orders`. */
export function isStillAllowed(route: string): boolean {
  const [method = "", path = ""] = route.split(" ");
  return method === "GET" || method === "HEAD" || stillAllowed.some((allowed) => allowed.test(path.replace("/api/v1", "")));
}

/** Throws `FEATURE_UNAVAILABLE` for a write while a Super admin repairs something. */
export async function refuseWhileReadOnly(route: string): Promise<void> {
  if (isStillAllowed(route) || !readEnv(process.env).DATABASE_URL) return;
  const { rows } = await asVisitor((database) => sql<{ isReadOnly: boolean }>`select app.is_read_only() as is_read_only`.execute(database));
  if (rows[0]!.isReadOnly) throw new ApiError("FEATURE_UNAVAILABLE");
}
