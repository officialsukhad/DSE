import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { paymentPageSchema } from "../../contracts/commerce";
import type {
  createPlanRequestSchema, managedSubscriptionsResponseSchema, offerOptionsSchema, Referral, savePlanOfferRequestSchema, startSubscriptionRequestSchema, Subscription, SubscriptionPlan,
  subscriptionPlansResponseSchema, subscriptionsResponseSchema,
} from "../../contracts/finance";
import { closeEndedPages, openPage } from "../commerce/checkout";
import { friendCents, holdMinutes, isSelling, offersGifts, offersGroups, offersLicences, offersReferrals, offersSubscriptions, rewardCents } from "../commerce/rules";
import { asVisitor, jobsDatabase } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { fingerprint } from "../identity/codes";
import { hasProof, type Session } from "../identity/session";
import { keyed } from "../keyed";
import { isLaunchEnforced, requireMayBuy } from "../launch/gate";
import { log } from "../log";
import { paymentCompany, type ChargeRequest } from "../payments/company";
import { applyPayment } from "../payments/records";
import { once } from "../publishing/once";
import { traced } from "../tracing";

/** Subscriptions and referrals. Off until the client has written the policy. The database holds the rules. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type PageQuery = z.infer<typeof pageQuerySchema>;

/** Every request about one that is off is refused before anything is read. */
function needSubscriptions(): void {
  if (!offersSubscriptions()) throw new ApiError("FEATURE_UNAVAILABLE");
}
export const offerOptions = (): z.infer<typeof offerOptionsSchema> => ({
  subscriptions: offersSubscriptions(), referrals: offersReferrals(), gifts: offersGifts(), groups: offersGroups(), schoolLicences: offersLicences(),
});

// ---- Plans ----

type PlanRow = SubscriptionPlan & { readonly createdAt: Date };
const toPlan = ({ id, version, title, description, priceCents, every, courseIds, isOpen }: PlanRow): SubscriptionPlan => ({ id, version, title, description, priceCents, every, courseIds, isOpen });

async function plansOf(database: Pick<Database, "getExecutor">, view: "open_plans" | "managed_plans", { cursor, limit }: PageQuery): Promise<z.infer<typeof subscriptionPlansResponseSchema>> {
  const cursors = pageCursors("plans", view);
  const after = cursors.read(cursor);
  const { rows } = await sql<PlanRow>`
    select * from ${sql.id("app", view)} where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
  `.execute(database);
  return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toPlan);
}
export function listOpenPlans(query: PageQuery): Promise<z.infer<typeof subscriptionPlansResponseSchema>> {
  needSubscriptions();
  return asVisitor((database) => plansOf(database, "open_plans", query));
}
export function listManagedPlans(session: Session, query: PageQuery): Promise<z.infer<typeof subscriptionPlansResponseSchema>> {
  needSubscriptions();
  return asSignedIn(session, (transaction) => plansOf(transaction, "managed_plans", query));
}

async function findPlan(transaction: Database, id: string): Promise<SubscriptionPlan> {
  const { rows } = await sql<PlanRow>`select * from app.managed_plans where id = ${id}`.execute(transaction);
  return toPlan(rows[0]!);
}
export function addPlan(session: Session, body: z.infer<typeof createPlanRequestSchema>, key: string): Promise<SubscriptionPlan> {
  needSubscriptions();
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "plans.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.save_plan(null, null, ${JSON.stringify(body)}::jsonb, false, ${hasProof(session)}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findPlan(transaction, id);
  });
}
export function savePlan(session: Session, id: string, { version, isOpen, ...plan }: z.infer<typeof savePlanOfferRequestSchema>): Promise<SubscriptionPlan> {
  needSubscriptions();
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_plan(${id}, ${version}, ${JSON.stringify(plan)}::jsonb, ${isOpen}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return findPlan(transaction, id);
  });
}

// ---- Subscriptions ----

type SubscriptionRow = Omit<Subscription, "plan" | "startedAt" | "paidUntil" | "renewsAt"> & {
  readonly planId: string;
  readonly title: Subscription["plan"]["title"];
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly paidUntil: Date | null;
  readonly renewsAt: Date | null;
};
const toSubscription = (row: SubscriptionRow): Subscription => ({
  id: row.id,
  version: row.version,
  plan: { id: row.planId, title: row.title },
  priceCents: row.priceCents,
  every: row.every,
  state: row.state,
  startedAt: row.startedAt?.toISOString() ?? null,
  paidUntil: row.paidUntil?.toISOString() ?? null,
  renewsAt: row.renewsAt?.toISOString() ?? null,
  canCancel: row.canCancel,
});

export function listSubscriptions(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof subscriptionsResponseSchema>> {
  needSubscriptions();
  const cursors = pageCursors("subscriptions");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SubscriptionRow>`
      select * from app.my_subscriptions where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toSubscription);
  });
}
export function listManagedSubscriptions(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof managedSubscriptionsResponseSchema>> {
  needSubscriptions();
  const cursors = pageCursors("managedSubscriptions");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SubscriptionRow & { readonly personId: string; readonly personName: string | null; readonly email: string }>`
      select * from app.managed_subscriptions where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), (row) => ({ ...toSubscription(row), learner: { id: row.personId, name: row.personName, email: row.email } }));
  });
}

/** The first period is an unpaid order with a payment page, as from the cart. The same key gives the same page. */
export async function startSubscription(session: Session, body: z.infer<typeof startSubscriptionRequestSchema>, typedKey: string): Promise<z.infer<typeof paymentPageSchema>> {
  needSubscriptions();
  const orderId = await asSignedIn(session, async (transaction) => {
    await requireMayBuy(transaction, session.personId, "subscription");
    const { rows } = await sql<{ id: string }>`
      select app.start_subscription(${body.planId}, ${body.version}, ${keyed("subscription", session.personId, typedKey)}, ${fingerprint(body.planId, String(body.version))},
        ${`${holdMinutes} minutes`}::interval) as id
    `.execute(transaction);
    return rows[0]!.id;
  });
  closeEndedPages(session);
  return openPage(session, orderId);
}

export async function cancelSubscription(session: Session, id: string): Promise<Subscription> {
  needSubscriptions();
  const subscription = await asSignedIn(session, async (transaction) => {
    await sql`select app.cancel_subscription(${id})`.execute(transaction);
    const { rows } = await sql<SubscriptionRow>`select * from app.my_subscriptions where id = ${id}`.execute(transaction);
    return toSubscription(rows[0]!);
  });
  closeEndedPages(session);
  return subscription;
}

// ---- Referrals ----

export function readReferral(session: Session): Promise<Referral> {
  if (!offersReferrals()) throw new ApiError("FEATURE_UNAVAILABLE");
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ referral: Referral }>`select app.my_referral(${friendCents}) as referral`.execute(transaction);
    const { code, used, waiting, coupons } = rows[0]!.referral;
    return { code, used, waiting, coupons };
  });
}

// ---- For the jobs ----

const mostAtOnce = 25;

/**
 * Charges what is due. The payment is saved first, and the company is asked outside a transaction. If it does not
 * answer, the same payment is asked for again later. While subscriptions are off or sales are paused, nothing new is charged.
 */
export async function renewSubscriptions(): Promise<void> {
  const company = offersSubscriptions() ? paymentCompany() : null;
  const { rows } = await sql<{ charge: ChargeRequest | null }>`select charge from app.take_renewals(${company?.name ?? null}, ${mostAtOnce}, ${isLaunchEnforced()}) as charge`.execute(jobsDatabase());
  if (!company) return;
  for (const { charge } of rows) {
    if (!charge) {
      log("error", "subscription.notOrdered");
      continue;
    }
    try {
      await applyPayment(company.name, await traced("payments.chargeAgain", () => company.chargeAgain(charge)), null);
    } catch (error) {
      log("warn", "subscription.chargeFailed", {}, error);
    }
  }
}

export async function rewardReferrals(): Promise<void> {
  if (!offersReferrals() || !isSelling()) return;
  await sql`select app.reward_referrals(${rewardCents}, ${mostAtOnce})`.execute(jobsDatabase());
}
