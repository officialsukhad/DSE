import type { HealthResponse } from "@/contracts/health";
import { database } from "@/server/database/pool";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";
import { traced } from "@/server/tracing";

/** A monitor needs a quick answer, so this waits less than other requests do. */
const patienceMs = 2000;

/** Says whether this server can reach its database. */
export const GET = apiRoute("GET /api/v1/health", async () => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The database did not answer in time")), patienceMs);
  });
  try {
    await traced("database.query", () => Promise.race([database().query("select 1"), tooSlow]));
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  } finally {
    clearTimeout(timer);
  }
  return Response.json({ status: "ok" } satisfies HealthResponse);
});
