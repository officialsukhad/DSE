import { z } from "zod";

/** `GET /api/v1/health`. A failed check is the usual error response, with no internal detail in either. */
export const healthResponseSchema = z.strictObject({ status: z.literal("ok") });

export type HealthResponse = z.infer<typeof healthResponseSchema>;
