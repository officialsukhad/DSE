import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import type { Viewer } from "../../contracts/viewer";
import { findSession } from "./session";

/**
 * Who is looking at this page, for pages rendered on the server. Null when nobody is signed in.
 * It follows the same rules as `GET /api/v1/viewer`. While `nextStep` is not null, open nothing but that step.
 */
export const currentViewer = cache(async (): Promise<Viewer | null> => {
  const session = await findSession(await headers(), { renew: false });
  return session?.viewer ?? null;
});
