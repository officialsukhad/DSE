import type { z } from "zod";
import { ordersQuerySchema, type ordersResponseSchema } from "@/contracts/commerce";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { listOrders } from "@/server/commerce/orders";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";

/** The student's own orders, newest first. */
export const GET = apiRoute("GET /api/v1/orders", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, ordersQuerySchema);
  return reply((await listOrders(session, query)) satisfies z.infer<typeof ordersResponseSchema>, { session });
});
