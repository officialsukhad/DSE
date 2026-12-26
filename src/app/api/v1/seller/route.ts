import type { z } from "zod";
import type { sellerResponseSchema } from "@/contracts/commerce";
import { receiptIssuer } from "@/server/commerce/rules";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";

/** Who sells the courses. It has to be public wherever a price is. */
export const GET = apiRoute("GET /api/v1/seller", () => Promise.resolve(reply({ seller: receiptIssuer() } satisfies z.infer<typeof sellerResponseSchema>)));
