import type { offerOptionsSchema } from "@/contracts/finance";
import { offerOptions } from "@/server/finance/offers";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/offer-options", () => Promise.resolve(reply(offerOptions() satisfies z.infer<typeof offerOptionsSchema>)));
