import type { BrowserContext, Request, Route } from "@playwright/test";
import type { z } from "zod";
import {
  acceptTermsRequestSchema,
  accountResponseSchema,
  changeEmailRequestSchema,
  changePasswordRequestSchema,
  confirmPasswordRequestSchema,
  confirmSecondStepSetupRequestSchema,
  confirmSecondStepSetupResponseSchema,
  detailsRequestSchema,
  detailsResponseSchema,
  devicesResponseSchema,
  marketingConsentRequestSchema,
  parentContactRequestSchema,
  parentContactSchema,
  secondStepSetupResponseSchema,
} from "../../src/contracts/account";
import { errorResponseSchema, idempotencyHeader, idempotencyKeySchema, type FieldError } from "../../src/contracts/api";
import {
  availabilityResponseSchema,
  confirmRecoveryRequestSchema,
  recoveryRequestSchema,
  registerRequestSchema,
  resendCodeRequestSchema,
  secondStepRequestSchema,
  sendCodeRequestSchema,
  signInRequestSchema,
} from "../../src/contracts/auth";
import { errorDefinitions, isRetryable, type ErrorCode } from "../../src/contracts/errors";
import { sellerResponseSchema } from "../../src/contracts/commerce";
import { codeChallengeSchema, confirmCodeRequestSchema } from "../../src/contracts/identity";
import { studyPlanSchema } from "../../src/contracts/planner";
import { studentHomeSchema } from "../../src/contracts/learning";
import { siteMenusSchema, statusSchema } from "../../src/contracts/operations";
import type { Permission } from "../../src/contracts/permissions";
import { policyChangesResponseSchema } from "../../src/contracts/requests";
import type { SignedInWorkspace } from "../../src/contracts/routes";
import { publicPagesResponseSchema } from "../../src/contracts/site-content";
import {
  inviteStaffRequestSchema,
  inviteStaffResponseSchema,
  setStaffWorkspacesRequestSchema,
  staffMemberSchema,
  staffResponseSchema,
  type StaffInvitation,
  type StaffMember,
  type StaffWorkspace,
} from "../../src/contracts/staff";
import { exampleAssistantOptions, examplePreferences } from "../../tests/support/operations-examples";
import { currentViewerResponseSchema, viewerResponseSchema, type SignInStep, type Viewer } from "../../src/contracts/viewer";

/** The server refuses this one as too common. */
export const commonPassword = "passwordpassword";

/** Made up. It is never a real password. */
export const password = "made-up words for testing";
export const goodCode = "000000";
export const backupCode = "backup-0001";

type Account = {
  email: string;
  /** Null for an invited person who has not set one. */
  password: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  isEmailVerified: boolean;
  hasAcceptedTerms: boolean;
  isStaff: boolean;
  /** Leave out for a student, or a tutor if `isStaff`. */
  workspaces?: SignedInWorkspace[];
  /** Goes up with each change of access. */
  version: number;
  hasSecondStep: boolean;
  marketingConsent: boolean;
  parentContact: z.infer<typeof parentContactSchema> | null;
};

type Session = {
  id: string;
  account: Account;
  /** Both end 10 minutes after the last time. `forgetConfirmations` makes that happen at once. */
  hasConfirmedPassword: boolean;
  hasDoneSecondStep: boolean;
  /** At sign-in the second step is asked once, and later only before a sensitive change. */
  hasPassedSecondStep: boolean;
  /** Waits for its code. Until then the old email stays. */
  newEmail?: string;
};
export type Reply = { status: number; json?: unknown; csv?: string };
type Received = { path: string; key: string | undefined; body: unknown };

/** What the pages so far ask about. The real list is in src/server/identity/permissions.ts. */
const siteContent = [
  "page.edit",
  "page.publish",
  "article.edit",
  "article.publish",
  "faq.edit",
  "batch.manage",
  "review.moderate",
] as const satisfies Permission[];
const money = ["payment.view", "refund.approve"] as const satisfies Permission[];
const tickets = ["ticket.view", "ticket.reply", "ticket.escalate", "analytics.view"] as const satisfies Permission[];
const permissionsOf: Partial<Record<SignedInWorkspace, readonly Permission[]>> = {
  tutor: ["course.create", "course.edit", "course.submit", "video.manage", "bankQuestion.edit", "bankQuestion.import", "game.edit", "aiDraft.create", "announcement.send"],
  admin: ["migration.run", "community.moderate", "community.manage", "learner.view", "game.approve", "access.grant", "access.revoke", "announcement.send", "campaign.manage", "banner.manage", "subscription.manage", "video.manage", "audit.view", "setting.edit", "dataRequest.manage", "feedback.answer", "referenceData.publish", "certificate.revoke", "integration.manage", "role.grant", "course.approve", "course.publish", "category.manage", "policy.publish", "coupon.manage", ...siteContent, ...money, ...tickets],
  content: [...siteContent, "referenceData.edit", "media.manage", "feedback.answer", "game.edit", "game.approve", "banner.manage", "note.publish"],
  finance: [...money, "order.view", "subscription.manage", "dispute.manage", "settlement.manage", "earning.approve", "financeReport.view"],
  marketing: ["coupon.manage", "campaign.manage", "banner.manage", "announcement.send", "analytics.view"],
  support: [...tickets, "feedback.answer", "community.moderate", "learner.view"],
};

export class Refusal extends Error {
  readonly code: ErrorCode;
  readonly fields: FieldError[];
  readonly retryAfterSeconds: number | null;
  constructor(code: ErrorCode, fields: FieldError[] = [], retryAfterSeconds: number | null = null) {
    super(code);
    this.code = code;
    this.fields = fields;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const emptyHome = {
  continueWith: [],
  dueTasks: [],
  openAttempts: [],
  recentResults: [],
  revisionTasks: [],
  cardsDue: 0,
  mistakesOpen: 0,
  unread: 0,
};

/**
 * Answers the sign-in requests as the S02 contract says, for what a real server cannot be told to do,
 * such as losing a reply. The real one needs its own tests.
 * It checks every request and reply with the shared schemas. One server can serve several browsers.
 * It proves what the pages do. It proves nothing about the real server.
 */
export class IdentityServer {
  terms = { terms: "draft-1", privacy: "draft-1" };
  isRegistrationOpen = true;
  readonly accounts = new Map<string, Account>();
  readonly received: Received[] = [];
  /** What the next request to a path gets instead of its usual answer. `lost` does the work, then drops the reply. */
  readonly next = new Map<string, Refusal | "lost">();
  private readonly sessions = new Map<BrowserContext, Session>();
  private readonly challenges = new Map<string, { account: Account | null; destination: string }>();
  isRecoveryOpen = true;
  readonly invitations: StaffInvitation[] = [];
  /** How many devices one reply holds. */
  devicesPerPage = 20;
  private readonly repeated = new Map<string, Reply>();
  private count = 0;

  addAccount(change: Partial<Account> & { email: string }): Account {
    const account: Account = {
      password,
      firstName: "Tai Man",
      lastName: "Chan",
      phone: "+85200000000",
      isEmailVerified: true,
      hasAcceptedTerms: true,
      isStaff: false,
      version: 1,
      hasSecondStep: false,
      marketingConsent: false,
      parentContact: null,
      ...change,
    };
    this.accounts.set(account.email, account);
    return account;
  }

  refuseNext(path: string, code: ErrorCode, options: { fields?: FieldError[]; retryAfterSeconds?: number } = {}) {
    this.next.set(path, new Refusal(code, options.fields, options.retryAfterSeconds));
  }

  requestsTo(path: string): Received[] {
    return this.received.filter((request) => request.path === path);
  }

  endSession(context: BrowserContext) {
    this.sessions.delete(context);
  }

  /** Ten minutes pass. */
  forgetConfirmations() {
    for (const session of this.sessions.values()) session.hasConfirmedPassword = session.hasDoneSecondStep = false;
  }

  /** Who is signed in to this browser, once every step is done. */
  readyViewer(context: BrowserContext): Viewer | null {
    const session = this.sessions.get(context);
    return session && !this.stepOf(session) ? this.viewerOf(session) : null;
  }

  /** What the server asks for before a sensitive change, or null when it was given a moment ago. */
  missingProof(context: BrowserContext): "PASSWORD_REQUIRED" | "SECOND_STEP_REQUIRED" | null {
    const session = this.sessions.get(context);
    if (!session?.hasConfirmedPassword) return "PASSWORD_REQUIRED";
    return session.account.hasSecondStep && !session.hasDoneSecondStep ? "SECOND_STEP_REQUIRED" : null;
  }

  /** Starts with every step done, for tests that are not about signing in. */
  signInAtOnce(context: BrowserContext, account: Account) {
    const session = this.start(context, account);
    session.hasPassedSecondStep = true;
  }

  async attach(context: BrowserContext) {
    await context.route("**/api/v1/**", (route) => this.answer(context, route));
  }

  private async answer(context: BrowserContext, route: Route) {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const key = request.headers()[idempotencyHeader.toLowerCase()];
    this.received.push({ path, key, body: request.postDataJSON() });
    const special = this.next.get(path);
    this.next.delete(path);
    let reply: Reply;
    try {
      if (special instanceof Refusal) throw special;
      reply = (key && this.repeated.get(key)) || this.handle(context, `${request.method()} ${path}`, request, key);
      if (key) this.repeated.set(key, reply);
    } catch (error) {
      reply = refusalReply(error);
    }
    // A new session's cookie is lost with its reply.
    if (special === "lost" && ["/auth/register/confirm", "/auth/sign-in"].includes(path)) this.sessions.delete(context);
    if (special === "lost") return route.abort("connectionreset");
    return route.fulfill(reply.json === undefined ? { status: reply.status } : { status: reply.status, json: reply.json });
  }

  private handle(context: BrowserContext, name: string, request: Request, key: string | undefined): Reply {
    const read = <Schema extends z.ZodType>(schema: Schema): z.infer<Schema> => {
      const parsed = schema.safeParse(request.postDataJSON());
      if (!parsed.success) throw new Refusal("VALIDATION_FAILED");
      return parsed.data;
    };
    const mustHaveKey = () => {
      if (!idempotencyKeySchema.safeParse(key).success) throw new Error(`${name} needs a key`);
    };
    const session = this.sessions.get(context);
    const at = (step: SignInStep): Session => {
      if (!session) throw new Refusal("UNAUTHENTICATED");
      if (this.stepOf(session) !== step) throw new Refusal("PROFILE_INCOMPLETE");
      return session;
    };
    const signedIn = (): Session => {
      if (!session) throw new Refusal("UNAUTHENTICATED");
      if (this.stepOf(session)) throw new Refusal("PROFILE_INCOMPLETE");
      return session;
    };
    const confirmed = (current: Session): Session => {
      if (!current.hasConfirmedPassword) throw new Refusal("PASSWORD_REQUIRED");
      if (current.account.hasSecondStep && !current.hasDoneSecondStep) throw new Refusal("SECOND_STEP_REQUIRED");
      return current;
    };
    const sensitive = () => confirmed(signedIn());
    const student = () => {
      if (signedIn().account.isStaff) throw new Refusal("ACTION_FORBIDDEN");
      return sensitive().account;
    };
    const settingUp = () => {
      if (session && this.stepOf(session) === "setUpSecondStep") return session;
      if (!signedIn().account.isStaff) throw new Refusal("ACTION_FORBIDDEN");
      return sensitive();
    };
    const superAdmin = () => {
      const current = signedIn();
      if (!workspacesOf(current.account).includes("admin")) throw new Refusal("FORBIDDEN");
      return current;
    };
    const done = { status: 204 };
    const viewer = (current: Session): Reply => ({
      status: 200,
      json: viewerResponseSchema.parse({ viewer: this.viewerOf(current) }),
    });

    switch (name) {
      // The header and footer of every page ask for this. `SiteServer` has the pages.
      case "GET /pages":
        return { status: 200, json: publicPagesResponseSchema.parse({ items: [] }) };
      // Null, as in production until the company's details are set. `CommerceServer` has them.
      case "GET /seller":
        return { status: 200, json: sellerResponseSchema.parse({ seller: null }) };
      // Every page asks whether a repair is announced, and which links staff chose. `OperationsServer` has them.
      case "GET /status":
        return { status: 200, json: statusSchema.parse({ checkedAt: "2027-01-05T02:00:00.000Z", items: [], maintenance: { state: "off", startsAt: null, endsAt: null, message: { en: "", "zh-HK": "" } } }) };
      case "GET /site-menus":
        return { status: 200, json: siteMenusSchema.parse({ header: [], footer: [] }) };
      case "GET /policy-changes":
        return { status: 200, json: policyChangesResponseSchema.parse({ items: [] }) };
      case "GET /viewer":
        return {
          status: 200,
          json: currentViewerResponseSchema.parse({ viewer: session ? this.viewerOf(session) : null }),
        };
      case "GET /auth/availability":
        return {
          status: 200,
          json: availabilityResponseSchema.parse({
            registration: this.isRegistrationOpen,
            recovery: this.isRecoveryOpen,
            currentTerms: this.terms,
          }),
        };
      case "POST /auth/register": {
        mustHaveKey();
        const body = read(registerRequestSchema);
        if (JSON.stringify(body.acceptedTerms) !== JSON.stringify(this.terms)) throw new Refusal("CONFLICT");
        const isKnown = this.accounts.has(body.email);
        const account = isKnown ? null : this.newAccount(body);
        return this.challenge(account, body.email);
      }
      case "POST /auth/register/resend": {
        mustHaveKey();
        const { challengeId } = read(resendCodeRequestSchema);
        const old = this.challenges.get(challengeId);
        if (!old) throw new Refusal("NOT_FOUND");
        this.challenges.delete(challengeId);
        return this.challenge(old.account, old.destination);
      }
      case "POST /auth/register/confirm": {
        const account = this.confirm(read(confirmCodeRequestSchema));
        account.isEmailVerified = true;
        this.accounts.set(account.email, account);
        return viewer(this.start(context, account));
      }
      case "POST /auth/sign-in": {
        const body = read(signInRequestSchema);
        const account = this.accounts.get(body.email);
        if (account?.password !== body.password) throw new Refusal("SIGN_IN_FAILED");
        return viewer(this.start(context, account));
      }
      case "POST /auth/email-code": {
        mustHaveKey();
        read(sendCodeRequestSchema);
        // Also before setting up a second step.
        const { account } = session?.account.isEmailVerified && (session.account.isStaff || !this.stepOf(session)) ? session : at("verifyEmail");
        return this.challenge(account, "s•••@example.invalid");
      }
      case "POST /auth/email-code/confirm": {
        const current = at("verifyEmail");
        this.confirm(read(confirmCodeRequestSchema)).isEmailVerified = true;
        return viewer(current);
      }
      case "POST /auth/sign-out":
        this.sessions.delete(context);
        return { status: 204 };
      case "POST /account/terms": {
        const current = at("acceptTerms");
        if (JSON.stringify(read(acceptTermsRequestSchema)) !== JSON.stringify(this.terms)) throw new Refusal("CONFLICT");
        current.account.hasAcceptedTerms = true;
        return viewer(current);
      }
      case "PUT /account/details": {
        const step = session && this.stepOf(session);
        const current = step === null ? sensitive() : at("confirmDetails");
        const { account } = current;
        const body = read(detailsRequestSchema);
        const differentFields = (["firstName", "lastName", "phone"] as const).filter(
          (field) => account[field === "lastName" ? "firstName" : field] !== null && account[field] !== body[field],
        );
        if (differentFields.length > 0 && !body.confirmChanges) {
          return { status: 200, json: detailsResponseSchema.parse({ outcome: "needsConfirmation", differentFields }) };
        }
        Object.assign(account, { firstName: body.firstName, lastName: body.lastName, phone: body.phone });
        return {
          status: 200,
          json: detailsResponseSchema.parse({ outcome: "saved", viewer: this.viewerOf(current) }),
        };
      }
      case "POST /auth/second-step": {
        if (!session) throw new Refusal("UNAUTHENTICATED");
        const { code } = read(secondStepRequestSchema);
        if (!session.account.hasSecondStep || (code !== goodCode && code !== backupCode)) throw new Refusal("CODE_INVALID");
        session.hasDoneSecondStep = session.hasPassedSecondStep = true;
        return viewer(session);
      }
      case "POST /auth/recovery": {
        mustHaveKey();
        const { email } = read(recoveryRequestSchema);
        return this.challenge(this.accounts.get(email) ?? null, email);
      }
      case "POST /auth/recovery/confirm": {
        const body = read(confirmRecoveryRequestSchema);
        const account = this.confirm(body);
        account.password = body.newPassword;
        account.isEmailVerified = true;
        this.endOthers(account);
        return done;
      }
      case "GET /account": {
        const { account } = signedIn();
        const { email, firstName, lastName, phone, marketingConsent, hasSecondStep, parentContact } = account;
        return {
          status: 200,
          json: accountResponseSchema.parse({
            firstName,
            lastName,
            nameOrder: "firstNameFirst",
            email,
            phone,
            acceptedTerms: { ...this.terms, acceptedAt: "2026-12-01T04:00:00.000Z" },
            marketingConsent,
            secondStepOn: hasSecondStep,
            parentContact,
          }),
        };
      }
      case "PUT /account/parent-contact": {
        const contact = { ...read(parentContactRequestSchema), changedAt: "2026-12-26T04:00:00.000Z" };
        student().parentContact = contact;
        return { status: 200, json: parentContactSchema.parse(contact) };
      }
      case "DELETE /account/parent-contact":
        student().parentContact = null;
        return done;
      case "PUT /account/marketing-consent":
        signedIn().account.marketingConsent = read(marketingConsentRequestSchema).marketingConsent;
        return done;
      case "POST /account/confirm-password": {
        const current = signedIn();
        if (read(confirmPasswordRequestSchema).password !== current.account.password) throw new Refusal("SIGN_IN_FAILED");
        current.hasConfirmedPassword = true;
        return done;
      }
      case "PUT /account/password": {
        const { newPassword } = read(changePasswordRequestSchema);
        const { account } = sensitive();
        if (newPassword === commonPassword) {
          throw new Refusal("VALIDATION_FAILED", [{ path: "newPassword", code: "TOO_COMMON" }]);
        }
        account.password = newPassword;
        this.endOthers(account, context);
        return done;
      }
      case "POST /account/email": {
        mustHaveKey();
        const { email } = read(changeEmailRequestSchema);
        const current = sensitive();
        current.newEmail = email;
        return this.challenge(this.accounts.has(email) ? null : current.account, email);
      }
      case "POST /account/email/confirm": {
        const current = sensitive();
        const account = this.confirm(read(confirmCodeRequestSchema));
        this.accounts.delete(account.email);
        account.email = current.newEmail!;
        this.accounts.set(account.email, account);
        return done;
      }
      case "POST /account/second-step": {
        settingUp();
        this.confirm(read(confirmCodeRequestSchema));
        return { status: 200, json: secondStepSetupResponseSchema.parse({ setupKey: "MADEUPKEYFORTEST", accountLabel: "s•••@example.invalid" }) };
      }
      case "POST /account/second-step/confirm": {
        const current = settingUp();
        if (read(confirmSecondStepSetupRequestSchema).code !== goodCode) throw new Refusal("CODE_INVALID");
        current.account.hasSecondStep = current.hasDoneSecondStep = current.hasPassedSecondStep = true;
        const backupCodes = [backupCode, "backup-0002"];
        return {
          status: 200,
          json: confirmSecondStepSetupResponseSchema.parse({ backupCodes, viewer: this.viewerOf(current) }),
        };
      }
      case "GET /account/devices": {
        const { account } = signedIn();
        const start = Number(new URL(request.url()).searchParams.get("cursor") ?? 0);
        const end = start + this.devicesPerPage;
        const all = [...this.sessions.values()].filter((other) => other.account === account);
        const items = all.slice(start, end).map(({ id }) => ({
          id,
          browser: id === "session-2" ? null : "Chrome",
          system: "Windows",
          lastUsedAt: "2026-12-26T04:00:00.000Z",
          current: id === session!.id,
        }));
        const nextCursor = end < all.length ? String(end) : null;
        return { status: 200, json: devicesResponseSchema.parse({ items, nextCursor }) };
      }
      case "POST /account/devices/sign-out-others":
        this.endOthers(signedIn().account, context);
        return done;
      case "GET /admin/staff": {
        superAdmin();
        const members = [...this.accounts.values()].filter(({ isStaff }) => isStaff).map(memberOf);
        return { status: 200, json: staffResponseSchema.parse({ items: [...this.invitations, ...members], nextCursor: null }) };
      }
      case "POST /admin/staff/invitations": {
        mustHaveKey();
        const { email, workspaces, confirmExistingAccount } = read(inviteStaffRequestSchema);
        const current = confirmed(superAdmin());
        if (email === current.account.email) throw new Refusal("ACTION_FORBIDDEN");
        const account = this.accounts.get(email);
        const answer = (json: unknown) => ({ status: 200, json: inviteStaffResponseSchema.parse(json) });
        if (!account) {
          this.invitations.unshift({
            kind: "invitation",
            id: `invitation-${++this.count}`,
            email,
            workspaces,
            expiresAt: "2027-01-02T04:00:00.000Z",
          });
          return answer({ outcome: "invited" });
        }
        const displayName = account.firstName && shownName(account.firstName, account.lastName);
        if (!confirmExistingAccount) return answer({ outcome: "needsConfirmation", displayName });
        if (!account.isStaff) this.endOthers(account);
        this.setAccess(account, [...new Set([...staffPart(account), ...workspaces])]);
        return answer({ outcome: "granted" });
      }
      default: {
        const invitation = /^DELETE \/admin\/staff\/invitations\/(.+)$/.exec(name)?.[1];
        if (invitation) {
          superAdmin();
          const index = this.invitations.findIndex(({ id }) => id === invitation);
          if (index < 0) throw new Refusal("NOT_FOUND");
          this.invitations.splice(index, 1);
          return done;
        }
        const member = /^PUT \/admin\/staff\/(.+)\/workspaces$/.exec(name)?.[1];
        if (member) {
          const current = confirmed(superAdmin());
          const { workspaces, version } = read(setStaffWorkspacesRequestSchema);
          const account = [...this.accounts.values()].find(({ email }) => idOf(email) === decodeURIComponent(member));
          if (!account) throw new Refusal("NOT_FOUND");
          if (account === current.account) throw new Refusal("ACTION_FORBIDDEN");
          if (account.version !== version) throw new Refusal("CONFLICT");
          this.setAccess(account, workspaces);
          return { status: 200, json: staffMemberSchema.parse(memberOf(account)) };
        }
        const device = /^DELETE \/account\/devices\/(.+)$/.exec(name)?.[1];
        if (device) {
          const { account } = signedIn();
          const found = [...this.sessions].find(([, other]) => other.id === device && other.account === account);
          if (!found) throw new Refusal("NOT_FOUND");
          this.sessions.delete(found[0]);
          return done;
        }
        // Signing in opens it. Only `LessonsServer` has something on it.
        if (name === "GET /student-home") {
          if (!workspacesOf(signedIn().account).includes("student")) throw new Refusal("FORBIDDEN");
          return { status: 200, json: studentHomeSchema.parse({ ...emptyHome, firstName: "Test" }) };
        }
        if (name === "GET /study-plan") {
          if (!workspacesOf(signedIn().account).includes("student")) throw new Refusal("FORBIDDEN");
          return { status: 200, json: studyPlanSchema.parse({ version: 0, settings: null, today: "2027-01-05", isOutdated: false, reminders: { dailyAt: null, weekly: false } }) };
        }
        if (name === "GET /account/preferences") {
          signedIn();
          return { status: 200, json: { ...examplePreferences, avatar: "none" } };
        }
        if (name === "GET /offer-options") return { status: 200, json: { subscriptions: false, referrals: false } };
        if (name === "GET /assistant-options") {
          signedIn();
          return { status: 200, json: exampleAssistantOptions };
        }
        if (name === "GET /performance/periods") return { status: 200, json: { items: [], nextCursor: null } };
        // Signing out opens the home page. Here nothing on it is published.
        if (/^GET \/(pages|courses|subjects|catalogue|batches|tutors|articles|reviews|faqs|banners)\b/.test(name) || /^GET \/(analytics|managed-[a-z]+(-requests)?|escalations|disputes|campaigns|moderation-cases|alerts)$/.test(name)) throw new Refusal("NOT_FOUND");
        throw new Error(`${name} is not part of these tests`);
      }
    }
  }

  /** Changes only the staff workspaces, from the person's next request. */
  setAccess(account: Account, workspaces: StaffWorkspace[]) {
    account.workspaces = [...workspacesOf(account).filter((workspace) => workspace === "student"), ...workspaces];
    account.isStaff = workspaces.length > 0;
    account.version++;
  }

  private newAccount(body: z.infer<typeof registerRequestSchema>): Account {
    const { email, firstName, lastName, phone } = body;
    return {
      email,
      password: body.password,
      firstName,
      lastName,
      phone,
      isEmailVerified: false,
      hasAcceptedTerms: true,
      isStaff: false,
      version: 1,
      hasSecondStep: false,
      marketingConsent: body.marketingConsent,
      parentContact: null,
    };
  }

  private start(context: BrowserContext, account: Account): Session {
    const session: Session = {
      id: `session-${++this.count}`,
      account,
      hasConfirmedPassword: true,
      hasDoneSecondStep: false,
      hasPassedSecondStep: false,
    };
    this.sessions.set(context, session);
    return session;
  }

  /** Ends every session of an account, except the one in `kept`. */
  private endOthers(account: Account, kept?: BrowserContext) {
    for (const [context, other] of this.sessions) {
      if (other.account === account && context !== kept) this.sessions.delete(context);
    }
  }

  private challenge(account: Account | null, destination: string): Reply {
    const challengeId = `challenge-${++this.count}`;
    this.challenges.set(challengeId, { account, destination });
    return {
      status: 202,
      json: codeChallengeSchema.parse({ challengeId, destination, expiresInSeconds: 600, resendInSeconds: 60 }),
    };
  }

  private confirm({ challengeId, code }: z.infer<typeof confirmCodeRequestSchema>): Account {
    const account = this.challenges.get(challengeId)?.account;
    if (!account || code !== goodCode) throw new Refusal("CODE_INVALID");
    this.challenges.delete(challengeId);
    return account;
  }

  private stepOf({ account, hasPassedSecondStep }: Session): SignInStep | null {
    if (!account.isEmailVerified) return "verifyEmail";
    if (account.isStaff && !account.hasSecondStep) return "setUpSecondStep";
    if (account.isStaff && !hasPassedSecondStep) return "secondStep";
    if (!account.hasAcceptedTerms) return "acceptTerms";
    if (account.firstName === null || account.phone === null) return "confirmDetails";
    return null;
  }

  private viewerOf(session: Session): Viewer {
    const { email, firstName, lastName, phone } = session.account;
    const nextStep = this.stepOf(session);
    return {
      id: idOf(email),
      displayName: nextStep ? null : shownName(firstName!, lastName),
      profileComplete: session.account.isEmailVerified && firstName !== null && phone !== null,
      nextStep,
      workspaces: nextStep ? [] : workspacesOf(session.account),
      permissions: nextStep ? [] : [...new Set(workspacesOf(session.account).flatMap((workspace) => permissionsOf[workspace] ?? []))],
    };
  }
}

const idOf = (email: string) => `test_${email}`;
const workspacesOf = ({ workspaces, isStaff }: Account): SignedInWorkspace[] => workspaces ?? [isStaff ? "tutor" : "student"];
const staffPart = (account: Account) =>
  workspacesOf(account).filter((workspace): workspace is StaffWorkspace => workspace !== "student");

const memberOf = (account: Account): StaffMember => ({
  kind: "member",
  id: idOf(account.email),
  displayName: account.firstName && shownName(account.firstName, account.lastName),
  email: account.email,
  workspaces: staffPart(account),
  version: account.version,
});

/** First name first. Chinese names have no space. */
function shownName(firstName: string, lastName: string | null): string {
  const isChinese = /^\p{Script=Han}+$/u.test(firstName + (lastName ?? ""));
  return lastName === null ? firstName : [firstName, lastName].join(isChinese ? "" : " ");
}

export function refusalReply(error: unknown): Reply {
  if (!(error instanceof Refusal)) throw error;
  const { code, fields, retryAfterSeconds } = error;
  return {
    status: errorDefinitions[code].status,
    json: errorResponseSchema.parse({
      error: { code, requestId: "req_madeup123", retryable: isRetryable(code), retryAfterSeconds, fields },
    }),
  };
}
