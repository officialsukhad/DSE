import type { BrowserContext, Request, Route } from "@playwright/test";
import type { z } from "zod";
import { acceptTermsRequestSchema, detailsRequestSchema, detailsResponseSchema } from "../../src/contracts/account";
import { errorResponseSchema, idempotencyHeader, idempotencyKeySchema, type FieldError } from "../../src/contracts/api";
import {
  availabilityResponseSchema,
  registerRequestSchema,
  resendCodeRequestSchema,
  sendCodeRequestSchema,
  signInRequestSchema,
} from "../../src/contracts/auth";
import { errorDefinitions, isRetryable, type ErrorCode } from "../../src/contracts/errors";
import { codeChallengeSchema, confirmCodeRequestSchema } from "../../src/contracts/identity";
import { currentViewerResponseSchema, viewerResponseSchema, type SignInStep, type Viewer } from "../../src/contracts/viewer";

/** Made up. It is never a real password. */
export const password = "made-up words for testing";
export const goodCode = "000000";

type Account = {
  email: string;
  password: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  hasAcceptedTerms: boolean;
  isStaff: boolean;
};

type Session = { account: Account; hasGivenDetails: boolean };
type Reply = { status: number; json?: unknown };
type Received = { path: string; key: string | undefined; body: unknown };

class Refusal extends Error {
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
  private readonly repeated = new Map<string, Reply>();
  private count = 0;

  addAccount(change: Partial<Account> & { email: string }): Account {
    const account: Account = {
      password,
      firstName: "Tai Man",
      lastName: "Chan",
      phone: "+85200000000",
      isEmailVerified: true,
      isPhoneVerified: true,
      hasAcceptedTerms: true,
      isStaff: false,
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
    const viewer = (current: Session): Reply => ({
      status: 200,
      json: viewerResponseSchema.parse({ viewer: this.viewerOf(current) }),
    });

    switch (name) {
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
            recovery: false,
            phoneCodes: true,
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
        return viewer(this.start(context, account, true));
      }
      case "POST /auth/sign-in": {
        const body = read(signInRequestSchema);
        const account = this.accounts.get(body.email);
        if (account?.password !== body.password) throw new Refusal("SIGN_IN_FAILED");
        return viewer(this.start(context, account, false));
      }
      case "POST /auth/email-code": {
        mustHaveKey();
        read(sendCodeRequestSchema);
        return this.challenge(at("verifyEmail").account, "s•••@example.invalid");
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
        const current = session && this.stepOf(session) === "verifyPhone" ? session : at("confirmDetails");
        const { account } = current;
        const body = read(detailsRequestSchema);
        const differentFields = (["firstName", "lastName", "phone"] as const).filter(
          (field) => account.firstName !== null && account[field] !== body[field],
        );
        if (differentFields.length > 0 && !body.confirmChanges) {
          return { status: 200, json: detailsResponseSchema.parse({ outcome: "needsConfirmation", differentFields }) };
        }
        if (account.phone !== body.phone) {
          account.isPhoneVerified = false;
          // A code sent to the old number stops working.
          for (const [id, sent] of this.challenges) if (sent.account === account) this.challenges.delete(id);
        }
        Object.assign(account, { firstName: body.firstName, lastName: body.lastName, phone: body.phone });
        current.hasGivenDetails = true;
        const phoneCodeRequired = !account.isPhoneVerified;
        return {
          status: 200,
          json: detailsResponseSchema.parse({ outcome: "saved", viewer: this.viewerOf(current), phoneCodeRequired }),
        };
      }
      case "POST /account/phone-code": {
        mustHaveKey();
        read(sendCodeRequestSchema);
        return this.challenge(at("verifyPhone").account, "+852 •••• ••00");
      }
      case "POST /account/phone-code/confirm": {
        const current = at("verifyPhone");
        this.confirm(read(confirmCodeRequestSchema)).isPhoneVerified = true;
        return viewer(current);
      }
      default:
        throw new Error(`${name} is not part of these tests`);
    }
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
      isPhoneVerified: false,
      hasAcceptedTerms: true,
      isStaff: false,
    };
  }

  private start(context: BrowserContext, account: Account, hasGivenDetails: boolean): Session {
    const session = { account, hasGivenDetails };
    this.sessions.set(context, session);
    return session;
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

  private stepOf({ account, hasGivenDetails }: Session): SignInStep | null {
    if (!account.isEmailVerified) return "verifyEmail";
    if (account.isStaff) return "setUpSecondStep";
    if (!account.hasAcceptedTerms) return "acceptTerms";
    if (!hasGivenDetails) return "confirmDetails";
    return account.isPhoneVerified ? null : "verifyPhone";
  }

  private viewerOf(session: Session): Viewer {
    const { email, firstName, lastName, isPhoneVerified } = session.account;
    const nextStep = this.stepOf(session);
    return {
      id: `test_${email}`,
      displayName: nextStep ? null : shownName(firstName!, lastName),
      profileComplete: firstName !== null && isPhoneVerified,
      nextStep,
      workspaces: nextStep ? [] : ["student"],
      permissions: [],
    };
  }
}

/** First name first. Chinese names have no space. */
function shownName(firstName: string, lastName: string | null): string {
  const isChinese = /^\p{Script=Han}+$/u.test(firstName + (lastName ?? ""));
  return lastName === null ? firstName : [firstName, lastName].join(isChinese ? "" : " ");
}

function refusalReply(error: unknown): Reply {
  if (!(error instanceof Refusal)) throw error;
  const { code, fields, retryAfterSeconds } = error;
  return {
    status: errorDefinitions[code].status,
    json: errorResponseSchema.parse({
      error: { code, requestId: "req_madeup123", retryable: isRetryable(code), retryAfterSeconds, fields },
    }),
  };
}
