import type { HealthResponse } from "@/contracts/health";
import { database } from "@/server/database/pool";
import { ApiError } from "@/server/http/api-error";
import { apiRoute } from "@/server/http/api-route";

/** Says whether this server can reach its database. */
export const GET = apiRoute("GET /api/v1/health", async () => {
  try {
    await database().query("select 1");
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  }
  return Response.json({ status: "ok" } satisfies HealthResponse);
});
