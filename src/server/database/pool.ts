import "server-only";
import { Pool } from "pg";
import { cloudflareRequest } from "../cloudflare";
import { isLocalEnvironment, readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { log } from "../log";

let shared: Pool | undefined;
const perRequest = new WeakMap<object, Pool>();

/** The web app's connections, as the restricted `dse_request` role. Always pass values as parameters. */
export function database(): Pool {
  const request = cloudflareRequest();
  if (!request) return (shared ??= createPool());
  // Cloudflare closes a request's connections when it ends, and stops one request from using another's.
  const pool = perRequest.get(request) ?? createPool();
  perRequest.set(request, pool);
  return pool;
}

function createPool(): Pool {
  const { APP_ENV, DATABASE_URL } = readEnv(process.env);
  if (!DATABASE_URL) throw new ApiError("PROVIDER_UNAVAILABLE");
  const created = new Pool({
    connectionString: DATABASE_URL,
    ssl: isLocalEnvironment(APP_ENV) ? false : { rejectUnauthorized: true },
    // Each server instance has its own pool, so keep it small.
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 2000,
    // Slightly longer than the role's own 5-second limit, for when the database cannot answer at all.
    query_timeout: 6000,
  });
  // Without this, a connection lost while idle would stop the whole server.
  created.on("error", (error) => log("warn", "database.connectionLost", {}, error));
  return created;
}
