import {
  cancelSubscriptionRequestSchema,
  createPlanRequestSchema,
  managedSubscriptionsResponseSchema,
  offerOptionsSchema,
  referralSchema,
  savePlanOfferRequestSchema,
  startSubscriptionRequestSchema,
  subscriptionPlanSchema,
  subscriptionPlansResponseSchema,
  subscriptionSchema,
  subscriptionsResponseSchema,
  type Subscription,
  type SubscriptionPlan,
} from "../../src/contracts/finance";
import { paymentPageSchema } from "../../src/contracts/commerce";
import { exampleReferral, exampleSubscription, exampleSubscriptionPlan } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { MoneyServer } from "./money-server";
import { ok, read } from "./site-server";

/** Subscriptions and referrals. Both are off, as on the site, until a test turns them on. */
export class OffersServer extends MoneyServer {
  offerOptions: { subscriptions: boolean; referrals: boolean; gifts?: boolean; groups?: boolean; schoolLicences?: boolean } = { subscriptions: false, referrals: false };
  plans: SubscriptionPlan[] = [{ ...structuredClone(exampleSubscriptionPlan), isOpen: true }];
  subscriptions: Subscription[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /offer-options", () => ok(offerOptionsSchema, this.offerOptions));
    this.on("GET /subscription-plans", () => {
      this.needs("subscriptions");
      return ok(subscriptionPlansResponseSchema, { items: this.plans.filter(({ isOpen }) => isOpen), nextCursor: null });
    });
    this.on("GET /subscriptions", ({ context }) => {
      this.needs("subscriptions");
      this.learner(context, false);
      return ok(subscriptionsResponseSchema, { items: this.subscriptions, nextCursor: null });
    });
    this.on("POST /subscriptions", ({ context, request }) => {
      this.needs("subscriptions");
      this.learner(context, false);
      const { planId, version } = read(startSubscriptionRequestSchema, this.body(request));
      if (this.planOf(planId).version !== version) throw new Refusal("CONFLICT");
      return ok(paymentPageSchema, { orderId: this.newId(), url: "https://payments.example.test/pay" }, 201);
    });
    this.on("POST /subscriptions/*/cancel", ({ context, request, parts: [id] }) => {
      this.needs("subscriptions");
      this.learner(context, false);
      const { version } = read(cancelSubscriptionRequestSchema, this.body(request));
      const found = this.subscriptions.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      return ok(subscriptionSchema, Object.assign(found, { state: found.paidUntil && Date.parse(found.paidUntil) > Date.now() && found.state !== "held" ? "ending" : "ended", renewsAt: null, canCancel: false, version: version + 1 }));
    });
    this.on("GET /managed-plans", ({ context }) => {
      this.staff(context, "subscription.manage");
      this.needs("subscriptions");
      return ok(subscriptionPlansResponseSchema, { items: this.plans, nextCursor: null });
    });
    this.on("POST /managed-plans", ({ context, request }) => {
      this.staff(context, "subscription.manage");
      const made = { ...read(createPlanRequestSchema, this.body(request)), id: this.newId(), version: 1, isOpen: false };
      this.proven(context);
      this.plans.push(made);
      return ok(subscriptionPlanSchema, made, 201);
    });
    this.on("PUT /managed-plans/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "subscription.manage");
      const next = read(savePlanOfferRequestSchema, this.body(request));
      const plan = this.planOf(id!);
      if (plan.version !== next.version) throw new Refusal("CONFLICT");
      this.proven(context);
      return ok(subscriptionPlanSchema, Object.assign(plan, next, { version: next.version + 1 }));
    });
    this.on("GET /managed-subscriptions", ({ context }) => {
      this.staff(context, "subscription.manage");
      this.needs("subscriptions");
      const learner = { id: this.newId(), name: "Test Student", email: "student@example.test" };
      return ok(managedSubscriptionsResponseSchema, { items: [{ ...(this.subscriptions[0] ?? exampleSubscription), learner }], nextCursor: null });
    });
    this.on("GET /referral", ({ context }) => {
      this.needs("referrals");
      this.learner(context, false);
      return ok(referralSchema, { ...exampleReferral, waiting: 1, coupons: [{ code: "THANKS1", amountCents: 5000, endsAt: "2027-06-30T15:59:59.000Z", isUsed: false }] });
    });
  }

  private needs(offer: "subscriptions" | "referrals") {
    if (!this.offerOptions[offer]) throw new Refusal("FEATURE_UNAVAILABLE");
  }

  private planOf(id: string) {
    const plan = this.plans.find((one) => one.id === id);
    if (!plan) throw new Refusal("NOT_FOUND");
    return plan;
  }
}
