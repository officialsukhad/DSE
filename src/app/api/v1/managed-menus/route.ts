import { managedMenusSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readManagedMenus, saveMenus } from "@/server/operations/media";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-menus", async (request) => {
  const session = await requirePermission(request, "page.publish");
  return reply((await readManagedMenus(session)) satisfies z.infer<typeof managedMenusSchema>, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-menus", async (request) => {
  const session = await requirePermission(request, "page.publish");
  const body = await readBody(request, managedMenusSchema);
  return reply((await saveMenus(session, body)) satisfies z.infer<typeof managedMenusSchema>, { session });
});
