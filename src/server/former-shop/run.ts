import "server-only";
import { sql } from "kysely";
import { jobsDatabase } from "../database/access";
import { openKept } from "../files/files";
import { log } from "../log";
import { formerShop, isRehearsal } from "./connection";
import { readExport, UnreadableFile, type PlacedOrder } from "./export-file";
import { readPage, ShopProblem } from "./shopify";

/** Each step has to end well within the database's limit of 5 seconds. */
const readAtOnce = 500;
const writtenAtOnce = 50;
/** How long one wake-up goes on. If there is more, the next one goes on from there. */
const mostSeconds = 20;
/** Longer than one file or page takes. Afterwards another server may read it, because the first was cut short. */
const lease = "2 minutes";
/** A shorter wait than this is not worth another wake-up. */
const longestPause = 5;

interface Reading {
  readonly id: string;
  readonly store: string;
  readonly source: "file" | "connection";
  readonly place: string | null;
  readonly cursor: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

/** Reads what was added, checks it, and does the imports and reversals that someone confirmed. */
export async function runFormerShop(): Promise<void> {
  const until = Date.now() + mostSeconds * 1000;
  const database = jobsDatabase();
  await sql`select app.clean_former_batches()`.execute(database);
  await sql`select app.remind_former_buyers('7 days', ${!isRehearsal()})`.execute(database);
  while (Date.now() < until && (await readNext().catch(notNow)));
  while (Date.now() < until) {
    const { rows } = await sql<{ isMore: boolean }>`select app.check_former_batch() as is_more`.execute(database);
    if (!rows[0]?.isMore) break;
  }
  while (Date.now() < until) {
    const { rows } = await sql<{ isMore: boolean }>`select app.run_former_batch(${writtenAtOnce}) as is_more`.execute(database);
    if (!rows[0]?.isMore) return;
  }
}

/** Storage that is away holds up only what has to be read. */
function notNow(error: unknown): false {
  log("error", "formerShop.readFailed", {}, error);
  return false;
}

/** False when nothing waits, or when it cannot be read now. */
async function readNext(): Promise<boolean> {
  const { rows } = await sql<{ reading: Reading | null }>`select app.take_former_reading(${lease}::interval) as reading`.execute(jobsDatabase());
  const reading = rows[0]?.reading;
  if (!reading) return false;
  return reading.source === "file" ? readFile(reading) : readFromShop(reading);
}

const end = (id: string, rows: number, problem: string | null) => sql`select app.end_former_reading(${id}, ${rows}, ${problem})`.execute(jobsDatabase());

async function readFile({ id, place }: Reading): Promise<boolean> {
  if (!place) {
    await end(id, 0, "fileGone");
    return true;
  }
  const keep = (orders: readonly PlacedOrder[]) => sql`select app.keep_former_orders(${id}, ${JSON.stringify(orders)}::jsonb)`.execute(jobsDatabase());
  let waiting: PlacedOrder[] = [];
  let count = 0;
  try {
    const source = await openKept(place);
    for await (const order of readExport(source)) {
      count += order.rows.length;
      waiting.push(order);
      if (waiting.length < readAtOnce) continue;
      await keep(waiting);
      waiting = [];
    }
    await keep(waiting);
    await end(id, count, null);
  } catch (error) {
    // Anything else, such as storage that is away, is tried again after the lease.
    if (!(error instanceof UnreadableFile)) throw error;
    log("warn", "formerShop.unreadable", { reason: error.problem });
    await end(id, 0, error.problem);
  }
  return true;
}

async function readFromShop({ id, store, cursor, from, to }: Reading): Promise<boolean> {
  const database = jobsDatabase();
  try {
    const settings = formerShop();
    // The settings changed after someone asked.
    if (settings?.store !== store) throw new ShopProblem("refused");
    const { orders, next } = await readPage(settings, { cursor, from: from!, to: to! });
    await sql`select app.keep_former_page(${id}, ${cursor}, ${JSON.stringify(orders)}::jsonb, ${next})`.execute(database);
    return true;
  } catch (error) {
    if (!(error instanceof ShopProblem)) throw error;
    log(error.waitSeconds === null ? "error" : "warn", "formerShop.notRead", { reason: error.problem }, error);
    if (error.waitSeconds === null) {
      await sql`select app.keep_former_connection(${store}, 'failing')`.execute(database);
      await end(id, 0, error.problem);
      return true;
    }
    await sql`select app.postpone_former_reading(${id}, ${`${error.waitSeconds} seconds`}::interval, ${lease}::interval)`.execute(database);
    if (error.waitSeconds > longestPause) return false;
    await new Promise((resolve) => setTimeout(resolve, error.waitSeconds! * 1000 + 50));
    return true;
  }
}
