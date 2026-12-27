import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { analyticsQuerySchema, type Analytics } from "../../contracts/operations";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { isRange } from "../http/day-range";
import type { Session } from "../identity/session";
import { traced } from "../tracing";

/** Figures about the whole site, by area. What each one means is in docs/contracts/s08-s13-operations.md. */

export const analyticsRangeSchema = analyticsQuerySchema.refine(isRange, { path: ["to"] });

export async function analytics(session: Session, { area, from, to }: z.infer<typeof analyticsRangeSchema>): Promise<Analytics> {
  const asOf = new Date().toISOString();
  return asSignedIn(session, async (transaction) => {
    const { rows } = await traced("operations.analytics", () => sql<{ told: Pick<Analytics, "figures" | "courses"> | null }>`select app.analytics(${area}, ${from}, ${to}) as told`.execute(transaction));
    const told = rows[0]?.told;
    if (!told) throw new ApiError("FORBIDDEN");
    return { area, from, to, asOf, figures: told.figures, courses: told.courses };
  });
}
