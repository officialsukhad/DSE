import "server-only";
import { sql } from "kysely";
import { type Integration, integrationKeys, type Status } from "../../contracts/operations";
import { aiProvider } from "../ai/provider";
import { cacheStore } from "../cache/store";
import { forgetFailures } from "../companies/guarded";
import { asVisitor, isDatabaseDown, jobsDatabase } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { readEnv } from "../env";
import { fileChecker } from "../files/checker";
import { fileStorage } from "../files/storage";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";
import { queue } from "../jobs/queue";
import { log } from "../log";
import { canSendMessages } from "../messages/messages";
import { paymentCompany } from "../payments/company";
import { videoCompany } from "../videos/company";

/** Whether the companies behind the site work. Nothing here ever gives a key, an address or a company's own words. */

type Key = (typeof integrationKeys)[number];
const nobody = "00000000-0000-4000-8000-000000000000";

/** What this server uses: a real company, a stand-in, or nothing. */
function usedFor(key: Key): "real" | "simulated" | "notSet" {
  const env = readEnv(process.env);
  const known = (isThere: boolean, isReal: boolean) => (isReal ? "real" : isThere ? "simulated" : "notSet");
  switch (key) {
    case "database": return "real";
    case "files": return known(fileStorage() !== null, env.FILES_ENDPOINT !== undefined);
    case "video": return known(videoCompany() !== null, env.BUNNY_API_KEY !== undefined);
    case "queue": return known(false, queue() !== null);
    case "cache": return known(false, cacheStore() !== undefined);
    // None of these four has a real company yet.
    case "fileChecker": return known(fileChecker() !== null, false);
    case "email": return known(canSendMessages(), false);
    case "payments": return known(paymentCompany() !== null, false);
    case "ai": return known(aiProvider() !== null, false);
  }
}

/** Asks for something that changes nothing. A stand-in has nothing to try. */
async function tryNow(key: Key): Promise<void> {
  if (key === "files") await fileStorage()!.sizeOf(`kept/${nobody}`);
  if (key === "video") await videoCompany()!.find(nobody);
  if (key === "queue") await queue()!.wake(0);
  if (key === "cache") await cacheStore()!.read("dse:check");
}

async function works(key: Key): Promise<boolean> {
  try {
    await tryNow(key);
    return true;
  } catch (error) {
    log("warn", "integration.failed", {}, error);
    return false;
  }
}

type Row = Pick<Integration, "key" | "waiting" | "failed"> & { readonly checkedAt: Date | null; readonly worked: boolean | null; readonly lastWorkedAt: Date | null };

const readRows = (session: Session): Promise<Row[]> =>
  asSignedIn(session, async (transaction) => (await sql<Row>`select * from app.managed_integrations order by array_position(${[...integrationKeys]}::text[], key)`.execute(transaction)).rows);

function toIntegration({ key, checkedAt, worked, lastWorkedAt, waiting, failed }: Row): Integration {
  const used = usedFor(key);
  // It just answered.
  if (key === "database") checkedAt = lastWorkedAt = new Date();
  const state = key === "database" ? "working" : used !== "real" ? used : worked === null ? "unknown" : worked ? "working" : "failing";
  return { key, state, checkedAt: checkedAt?.toISOString() ?? null, lastWorkedAt: lastWorkedAt?.toISOString() ?? null, waiting, failed };
}

export const listIntegrations = async (session: Session) => ({ items: (await readRows(session)).map(toIntegration) });

/** The company is asked before the database, never during its work. */
export async function checkIntegration(session: Session, name: string): Promise<Integration> {
  const key = integrationKeys.find((known) => known === name);
  if (!key) throw new ApiError("NOT_FOUND");
  if (usedFor(key) !== "notSet") {
    // Someone may have just repaired it.
    if (key === "files" || key === "queue") forgetFailures(key);
    if (key === "video") forgetFailures("videos");
    const worked = await works(key);
    await asSignedIn(session, (transaction) => sql`select app.save_check(${key}, ${worked})`.execute(transaction));
  }
  return (await listIntegrations(session)).items.find((item) => item.key === key)!;
}

/** For the jobs, so that the status page is never much older than a day. The queue is left out, because it is what calls. */
export async function checkIntegrations(): Promise<void> {
  const keys = integrationKeys.filter((key) => key !== "queue" && key !== "database" && usedFor(key) === "real");
  if (keys.length === 0) return;
  const { rows } = await sql<{ due: Key[] }>`select app.take_checks(${keys}::text[], '1 hour') as due`.execute(jobsDatabase());
  for (const key of rows[0]!.due) await sql`select app.keep_check(${key}, ${await works(key)})`.execute(jobsDatabase());
}

const groups = { learning: ["files", "video"], payments: ["payments"], email: ["email"] } as const satisfies Record<string, readonly Key[]>;

/** From the last checks. It asks no company, so that many visitors cost nothing. */
export async function readStatus(): Promise<Status> {
  type Found = { maintenance: Status["maintenance"]; checkedAt: string | null; checks: Partial<Record<Key, boolean>> };
  try {
    const { rows } = await asVisitor((database) => sql<{ status: string }>`select app.site_status()::text as status`.execute(database));
    const { maintenance, checkedAt, checks } = JSON.parse(rows[0]!.status) as Found;
    const stateOf = (key: Key): "working" | "down" | "unknown" => {
      const used = usedFor(key);
      if (used === "simulated") return "working";
      return used === "notSet" || checks[key] === undefined ? "unknown" : checks[key] ? "working" : "down";
    };
    const together = (keys: readonly Key[]) => {
      const states = keys.map(stateOf);
      return states.includes("down") ? "down" : states.includes("unknown") ? "unknown" : "working";
    };
    return {
      checkedAt: checkedAt ?? new Date().toISOString(),
      items: [
        { key: "website", state: "working" },
        ...(Object.keys(groups) as (keyof typeof groups)[]).map((key) => ({ key, state: together(groups[key]) }) as const),
      ],
      maintenance,
    };
  } catch (error) {
    if (!isDatabaseDown(error)) throw error;
    // The page must say so even when nothing else works.
    return {
      checkedAt: new Date().toISOString(),
      items: [{ key: "website", state: "down" }, ...(["learning", "payments", "email"] as const).map((key) => ({ key, state: "unknown" }) as const)],
      maintenance: { state: "off", startsAt: null, endsAt: null, message: { en: "", "zh-HK": "" } },
    };
  }
}
