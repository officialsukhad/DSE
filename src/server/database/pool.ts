import "server-only";
import { Pool } from "pg";
import { keptWhileSafe } from "../cloudflare";
import { isLocalEnvironment, readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { log } from "../log";

/** The web app's connections, as the restricted `dse_request` role. Always pass values as parameters. */
export const database = keptWhileSafe(() => createPool("DATABASE_URL", 5));

/** Connections as `dse_auth`, which can read password hashes and sessions. Only `src/server/identity/` uses it. */
export const signInPool = keptWhileSafe(() => createPool("AUTH_DATABASE_URL", 3));

/** Connections as `dse_payments`, which can mark an order as paid. Only `src/server/payments/` uses it. */
export const paymentsPool = keptWhileSafe(() => createPool("PAYMENTS_DATABASE_URL", 2));

/** Connections as `dse_jobs`, which works through the outbox. Only `src/server/jobs/` uses it. */
export const jobsPool = keptWhileSafe(() => createPool("JOBS_DATABASE_URL", 1));

/** Each server instance has its own pools, and on Cloudflare each request does, so keep them small. */
function createPool(setting: "DATABASE_URL" | "AUTH_DATABASE_URL" | "PAYMENTS_DATABASE_URL" | "JOBS_DATABASE_URL", max: number): Pool {
  const env = readEnv(process.env);
  const connectionString = env[setting];
  if (!connectionString) throw new ApiError("PROVIDER_UNAVAILABLE");
  const created = new Pool({
    connectionString,
    ssl: isLocalEnvironment(env.APP_ENV) ? false : { rejectUnauthorized: true },
    max,
    idleTimeoutMillis: 10_000,
    // Includes waiting for another request to finish with a connection. A few password checks at once keep the
    // server busy for seconds, so a short limit refuses people while the database is well.
    connectionTimeoutMillis: 6000,
    // Slightly longer than the role's own 5-second limit, for when the database cannot answer at all.
    query_timeout: 6000,
  });
  // Without this, a connection lost while idle would stop the whole server.
  created.on("error", (error) => log("warn", "database.connectionLost", {}, error));
  return created;
}
