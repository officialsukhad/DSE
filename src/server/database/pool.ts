import "server-only";
import { Pool } from "pg";
import { isLocalEnvironment, readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { log } from "../log";

type Setting = "DATABASE_URL" | "AUTH_DATABASE_URL";

const pools: Partial<Record<Setting, Pool>> = {};

/** The web app's connections, as the restricted `dse_request` role. Always pass values as parameters. */
export function database(): Pool {
  return (pools.DATABASE_URL ??= createPool("DATABASE_URL", 5));
}

/** Connections as `dse_auth`, which can read password hashes and sessions. Only `src/server/identity/` uses it. */
export function signInPool(): Pool {
  return (pools.AUTH_DATABASE_URL ??= createPool("AUTH_DATABASE_URL", 3));
}

/** Each server instance has its own pools, so keep them small. */
function createPool(setting: Setting, max: number): Pool {
  const env = readEnv(process.env);
  const connectionString = env[setting];
  if (!connectionString) throw new ApiError("PROVIDER_UNAVAILABLE");
  const created = new Pool({
    connectionString,
    ssl: isLocalEnvironment(env.APP_ENV) ? false : { rejectUnauthorized: true },
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 2000,
    // Slightly longer than the role's own 5-second limit, for when the database cannot answer at all.
    query_timeout: 6000,
  });
  // Without this, a connection lost while idle would stop the whole server.
  created.on("error", (error) => log("warn", "database.connectionLost", {}, error));
  return created;
}
