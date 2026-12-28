import "server-only";
import { sql } from "kysely";
import { asVisitor } from "../database/access";
import { readEnv } from "../env";
import { log } from "../log";

/** How long an answer is used again, so that a visit does not have to ask the database. */
const keptMs = 30 * 1000;
/** After a failure it is asked again sooner, so that a short one does not keep search engines away for long. */
const keptAfterFailureMs = 10 * 1000;
/** A page does not wait longer than this. */
const mostWaitMs = 2000;

let known = { isOpen: false, until: 0 };

/**
 * Whether search engines may list this site: only the real one, once its stage is `open`. Any doubt is a no.
 * `next.config.ts` tells them to stay away with every answer, and `src/proxy.ts` takes that back when this says yes.
 */
export async function mayBeListed(): Promise<boolean> {
  try {
    if (readEnv(process.env).APP_ENV !== "production") return false;
    if (Date.now() < known.until) return known.isOpen;
    known = { isOpen: await isOpen(), until: Date.now() + keptMs };
  } catch (error) {
    known = { isOpen: false, until: Date.now() + keptAfterFailureMs };
    log("warn", "launch.stageUnknown", {}, error);
  }
  return known.isOpen;
}

async function isOpen(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The stage took too long to read")), mostWaitMs);
  });
  const asked = asVisitor((database) => sql<{ isOpen: boolean }>`select app.is_launch_open() as is_open`.execute(database));
  try {
    return (await Promise.race([asked, late])).rows[0]?.isOpen === true;
  } finally {
    clearTimeout(timer);
  }
}
