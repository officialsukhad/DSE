import "server-only";
import { sql } from "kysely";
import type { Locale } from "../../i18n/locales";
import { isSelling } from "../commerce/rules";
import { CompanyPaused } from "../companies/guarded";
import { jobsDatabase } from "../database/access";
import { readEnv } from "../env";
import { removeUnusedFiles } from "../files/files";
import { renewSubscriptions, rewardReferrals } from "../finance/offers";
import { runFormerShop } from "../former-shop/run";
import { ApiError } from "../http/api-error";
import { readRaw } from "../http/read-body";
import { isLaunchEnforced } from "../launch/gate";
import { countEmail } from "../limits/emails";
import { log } from "../log";
import { sendMessage, type JobContent } from "../messages/messages";
import { checkIntegrations } from "../operations/integrations";
import { makeCopies } from "../operations/personal-data";
import { compareRecords } from "../payments/compare";
import { traced } from "../tracing";
import { sendCaptions } from "../videos/videos";
import { queue } from "./queue";

/** How long to wait after each failed try. After one more, the job is set aside for staff. */
const waitMinutes = [1, 5, 30, 120];
const mostTries = waitMinutes.length + 1;

/** Far longer than one try takes. Afterwards another may take over, because the first was cut short. */
const leaseMinutes = 2;

/** How often our records are compared with the payment company's, and how far back each time. */
const compareEveryHours = 24;
const compareBackHours = 72;

/** What one wake-up does at most. If there is more, it asks to be woken again. */
const mostAtOnce = 25;

/** What goes to many people at once. It never takes the room of an email about an order. */
const toMany: ReadonlySet<JobContent["kind"]> = new Set(["enrolmentOpen", "announcement", "policyChange", "planToday", "planWeek", "courseWaiting"]);
/** A gift is one email, for one person who paid for it. */
const isToMany = (content: JobContent): boolean => toMany.has(content.kind) && !(content.kind === "courseWaiting" && content.from === "gift");

/** One email that has to be sent. The database keeps it until it is done. */
interface Job {
  readonly id: string;
  readonly attempt: number;
  readonly to: string;
  readonly language: Locale | "both";
  readonly content: JobContent;
}

/**
 * Call it once a change with an outbox row is saved. If it fails, nothing is lost: the row waits for the next wake-up.
 */
export async function wakeJobs(): Promise<void> {
  if (!readEnv(process.env).JOBS_DATABASE_URL) return;
  const found = queue();
  if (!found) return runJobs();
  try {
    await found.wake(0);
  } catch (error) {
    // Nobody else would do it before the next order, so this server does the work itself.
    log("warn", "jobs.wakeFailed", {}, error);
    await runJobs();
  }
}

/** The entrance for the queue. A copied message does no harm, because the work is the same however often it is asked for. */
export async function receiveWake(request: Request): Promise<void> {
  const found = queue();
  // Then nobody can have signed it.
  if (!found) throw new ApiError("ACTION_FORBIDDEN");
  found.check(request.headers, await readRaw(request, 1024));
  await runJobs();
}

/** Does what is due. Several may run at once, and each job is taken by one of them. */
export async function runJobs(): Promise<void> {
  const database = jobsDatabase();
  await sql`select app.expire_orders(${mostAtOnce})`.execute(database);
  await sql`select app.tell_waitlist(${isSelling()} and app.sells_to_everyone(${isLaunchEnforced()}))`.execute(database);
  await sql`select app.tell_readers()`.execute(database);
  await sql`select app.send_announcements()`.execute(database);
  await sql`select app.remind_plans()`.execute(database);
  await sql`select app.fix_game_sets()`.execute(database);
  await sql`select app.forget_deleted_posts()`.execute(database);
  await sql`select app.forget_conversations()`.execute(database);
  await sql`select app.forget_showings()`.execute(database);
  await sql`select app.tell_about_invitations()`.execute(database);
  await sql`select app.remind_alerts()`.execute(database);
  // The database is awake now, so the figures are looked at also in a night without visitors.
  if (readEnv(process.env).SITE_FIGURES !== false) await sql`select app.measure_site()`.execute(database);
  for (let count = 0; count < mostAtOnce; count += 1) {
    const { rows } = await sql<{ job: Job | null }>`
      select app.take_job(${`${leaseMinutes} minutes`}::interval, ${mostTries}) as job
    `.execute(database);
    if (!rows[0]?.job) break;
    await traced("jobs.run", () => runJob(rows[0]!.job!));
  }
  await markAgain().catch((error: unknown) => log("error", "attempts.markAgainFailed", {}, error));
  await compareIfDue().catch((error: unknown) => log("error", "payment.compareFailed", {}, error));
  await sendCaptions().catch((error: unknown) => log("error", "video.captionsFailed", {}, error));
  await checkIntegrations().catch((error: unknown) => log("error", "integration.checkFailed", {}, error));
  await renewSubscriptions().catch((error: unknown) => log("error", "subscription.renewFailed", {}, error));
  await rewardReferrals().catch((error: unknown) => log("error", "referral.rewardFailed", {}, error));
  await runFormerShop().catch((error: unknown) => log("error", "formerShop.runFailed", {}, error));
  await makeCopies().catch((error: unknown) => log("error", "personalData.copyFailed", {}, error));
  await removeUnusedFiles().catch((error: unknown) => log("error", "files.removeFailed", {}, error));
  const waiting = queue();
  if (!waiting) return;
  const { rows } = await sql<{ seconds: number | null }>`
    select app.plan_wake('1 minute', ${`${compareEveryHours} hours`}::interval) as seconds
  `.execute(database);
  const seconds = rows[0]?.seconds ?? null;
  if (seconds === null) return;
  try {
    await waiting.wake(seconds);
  } catch (error) {
    // Otherwise the queue's own repeat would find a wake-up that nobody asked for, and leave it at that.
    await sql`select app.forget_wake()`.execute(database);
    throw error;
  }
}

/** After a tutor corrected an answer key. What is left waits for the next wake-up. */
async function markAgain(): Promise<void> {
  for (let count = 0; count < mostAtOnce; count += 1) {
    const { rows } = await sql<{ isMore: boolean }>`select app.mark_again(${mostAtOnce}) as is_more`.execute(jobsDatabase());
    if (!rows[0]?.isMore) return;
  }
}

async function compareIfDue(): Promise<void> {
  const { rows } = await sql<{ since: Date | null }>`
    select app.take_comparison(${`${compareEveryHours} hours`}::interval, ${`${compareBackHours} hours`}::interval) as since
  `.execute(jobsDatabase());
  if (rows[0]?.since) await compareRecords(rows[0].since);
}

/**
 * Sends one email, and only then says that it is done. If the server stops in between, the next try sends it again with
 * the same key, and the email provider drops the second one.
 */
async function runJob({ id, attempt, to, language, content }: Job): Promise<void> {
  const database = jobsDatabase();
  try {
    await countEmail(isToMany(content) ? "many" : "job", () => sendMessage({ ...content, to, language, key: id }));
  } catch (error) {
    // Nobody tried to send it, so this was no try.
    if (error instanceof CompanyPaused || (error instanceof ApiError && error.code === "RATE_LIMITED")) {
      await sql`select app.postpone_job(${id}, ${attempt}, ${`${error.retryAfterSeconds ?? 3600} seconds`}::interval)`.execute(database);
      return;
    }
    const wait = `${waitMinutes[attempt - 1] ?? 0} minutes`;
    const problem = error instanceof ApiError ? error.code : "sendFailed";
    const { rows } = await sql<{ isLast: boolean | null }>`
      select app.fail_job(${id}, ${attempt}, ${problem}, ${wait}::interval, ${mostTries}) as is_last
    `.execute(database);
    if (rows[0]?.isLast) log("error", "job.setAside", {}, error);
    else log("warn", "job.failed", {}, error);
    return;
  }
  await sql`select app.finish_job(${id})`.execute(database);
}
