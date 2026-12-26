import "server-only";
import { randomBytes } from "node:crypto";
import { isAPIError } from "better-auth/api";
import type { Permission } from "../../contracts/permissions";
import type { SignInStep, Viewer } from "../../contracts/viewer";
import { asPerson, signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { sessionCookie, signInLibrary } from "./better-auth";
import { displayName } from "./details";
import { permissionsOf } from "./permissions";
import { currentTerms } from "./terms";

const minute = 60 * 1000;
const hour = 60 * minute;
/** However often it is used, a session ends this long after it started. */
export const longestSession = 30 * 24 * hour;
/** The limits NIST recommends for accounts with a second step, read on 26 December 2026 at https://pages.nist.gov/800-63-4/sp800-63b.html */
export const staffSession = { longest: 24 * hour, idle: 1 * hour };
/** How long a typed password or second step allows sensitive changes. */
const proofLifetime = 10 * minute;

export interface Session {
  readonly id: string;
  readonly personId: string;
  readonly viewer: Viewer;
  readonly email: string;
  /** Holds a staff workspace, so a second step is needed. */
  readonly isStaff: boolean;
  /** An authenticator app is set up. */
  readonly hasSecondStep: boolean;
  readonly passwordConfirmedAt: Date;
  readonly secondStepConfirmedAt: Date | null;
  /** Cookies that the reply must set, when the session was started or renewed. */
  readonly cookies: readonly string[];
}

interface Options {
  /** A page being rendered cannot set cookies, so it must not renew the session either. */
  readonly renew: boolean;
}

/**
 * Decides who is signed in, and which sign-in step is left. Everything that needs to know asks this function.
 * Null means nobody.
 */
export async function findSession(headers: Headers, { renew }: Options): Promise<Session | null> {
  const { name } = sessionCookie();
  if (!headers.get("Cookie")?.includes(`${name}=`)) return null;
  const found = await readSession(headers, renew);
  if (!found) return null;
  const { session, user, cookies } = found;
  const account = await readAccount(user.id, session);
  if (isOver(session, account.isStaff)) {
    await signInDatabase().deleteFrom("identity.sessions").where("id", "=", session.id).execute();
    return null;
  }
  if (Date.now() - session.lastUsedAt.getTime() > minute) {
    await signInDatabase().updateTable("identity.sessions").set({ lastUsedAt: new Date() }).where("id", "=", session.id).execute();
  }
  const viewer = buildViewer(user, session, account);
  if (viewer.nextStep === null && !session.readyAt) {
    // From now on nothing is asked again in this session, even if the terms change.
    await signInDatabase()
      .updateTable("identity.sessions")
      .set({ readyAt: new Date() })
      .where("id", "=", session.id)
      .execute();
  }
  return {
    id: session.id,
    personId: user.id,
    viewer,
    email: user.email,
    isStaff: account.isStaff,
    hasSecondStep: account.hasSecondStep,
    passwordConfirmedAt: session.passwordConfirmedAt,
    secondStepConfirmedAt: session.secondStepConfirmedAt,
    cookies,
  };
}

/** Staff sessions are shorter, from the sign-in that asks for the second step. */
function isOver({ createdAt, lastUsedAt, readyAt, secondStepConfirmedAt }: SessionState, isStaff: boolean): boolean {
  const now = Date.now();
  if (createdAt.getTime() + longestSession <= now) return true;
  const isStaffSession = secondStepConfirmedAt !== null || (isStaff && !readyAt);
  return (
    isStaffSession &&
    (createdAt.getTime() + staffSession.longest <= now || lastUsedAt.getTime() + staffSession.idle <= now)
  );
}

async function readSession(headers: Headers, renew: boolean) {
  try {
    const { response, headers: reply } = await signInLibrary().api.getSession({
      headers: new Headers({ Cookie: headers.get("Cookie") ?? "" }),
      query: { disableRefresh: !renew },
      returnHeaders: true,
    });
    // The library does not know that the database always fills these in.
    return response && { user: response.user, session: response.session as SessionState, cookies: sessionCookies(reply) };
  } catch (error) {
    // It was ended by another request while this one was renewing it.
    if (isAPIError(error) && error.status === "UNAUTHORIZED") return null;
    throw error;
  }
}

/** Better Auth also clears cookies that we never set. */
export function sessionCookies(reply: Headers): string[] {
  return reply.getSetCookie().filter((cookie) => cookie.startsWith(`${sessionCookie().name}=`));
}

interface SessionState {
  readonly id: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date;
  readonly passwordConfirmedAt: Date;
  readonly secondStepConfirmedAt: Date | null;
  readonly detailsConfirmedAt: Date | null;
  readonly readyAt: Date | null;
}

async function readAccount(id: string, { readyAt }: SessionState) {
  const account = await asPerson(id, async (transaction) => ({
    profile: await transaction.selectFrom("app.profiles").selectAll().executeTakeFirst(),
    phone: await transaction.selectFrom("app.phones").selectAll().executeTakeFirst(),
    access: await transaction.selectFrom("app.workspaceAccess").select("workspace").orderBy("workspace").execute(),
    accepted: readyAt
      ? []
      : await transaction
          .selectFrom("app.consents")
          .select(["kind", "version"])
          .where("kind", "in", ["terms", "privacy"])
          .execute(),
  }));
  const isStaff = account.access.some(({ workspace }) => workspace !== "student");
  const secondStep = isStaff
    ? await signInDatabase()
        .selectFrom("identity.secondSteps")
        .select("confirmedAt")
        .where("userId", "=", id)
        .executeTakeFirst()
    : undefined;
  return { ...account, isStaff, hasSecondStep: Boolean(secondStep?.confirmedAt) };
}

function buildViewer(
  { id, emailVerified }: { readonly id: string; readonly emailVerified: boolean },
  { detailsConfirmedAt, readyAt, secondStepConfirmedAt }: SessionState,
  { profile, phone, access, accepted, isStaff, hasSecondStep }: Awaited<ReturnType<typeof readAccount>>,
): Viewer {
  const hasAccepted = (["terms", "privacy"] as const).every((kind) =>
    accepted.some((consent) => consent.kind === kind && consent.version === currentTerms[kind]),
  );

  // The order of docs/contracts/s02-web-proposal.md.
  function findStep(): SignInStep | null {
    if (readyAt) return null;
    if (!emailVerified) return "verifyEmail";
    if (isStaff && !hasSecondStep) return "setUpSecondStep";
    if (isStaff && !secondStepConfirmedAt) return "secondStep";
    if (!hasAccepted) return "acceptTerms";
    if (!profile || !phone || !detailsConfirmedAt) return "confirmDetails";
    return null;
  }

  const nextStep = findStep();
  const isReady = nextStep === null;
  // Someone given staff access while signed in uses it from their next sign-in, which asks for the second step.
  const open = access.map(({ workspace }) => workspace).filter((workspace) => workspace === "student" || secondStepConfirmedAt);
  const workspaces = isReady ? open : [];
  return {
    id,
    displayName: isReady && profile ? displayName(profile, profile.nameOrder) : null,
    profileComplete: Boolean(emailVerified && profile && phone),
    nextStep,
    workspaces,
    permissions: permissionsOf(workspaces),
  };
}

/** For requests that belong to one or more sign-in steps. Anything else needs `requireReady`. */
export async function requireStep(request: Request, ...steps: SignInStep[]): Promise<Session> {
  const session = await requireSession(request);
  const { nextStep } = session.viewer;
  // It was already done, perhaps in another tab.
  if (nextStep === null) throw new ApiError("CONFLICT");
  if (!steps.includes(nextStep)) refuse(nextStep);
  return session;
}

/** For everything behind sign-in: the person, once every step is done. */
export async function requireReady(request: Request): Promise<Session> {
  const session = await requireSession(request);
  if (session.viewer.nextStep !== null) refuse(session.viewer.nextStep);
  return session;
}

/**
 * For staff requests: the person, if they may do this, or any one of several things. Access is read again each time,
 * so a removal counts at once.
 */
export async function requirePermission(request: Request, ...anyOf: [Permission, ...Permission[]]): Promise<Session> {
  const session = await requireReady(request);
  if (!anyOf.some((permission) => holds(session, permission))) throw new ApiError("FORBIDDEN");
  return session;
}

export const holds = ({ viewer }: Session, permission: Permission): boolean => viewer.permissions.includes(permission);

/**
 * Before a sensitive change: the password, and for staff the second step, typed in the last 10 minutes.
 * `replacing` is for setting up a second step, when there may be none to ask for.
 */
export function requireProof(session: Session, { replacing = false } = {}): void {
  const isRecent = (time: Date | null) => time !== null && Date.now() - time.getTime() < proofLifetime;
  if (!isRecent(session.passwordConfirmedAt)) throw new ApiError("PASSWORD_REQUIRED");
  const needsSecondStep = session.isStaff && (session.hasSecondStep || !replacing);
  if (needsSecondStep && !isRecent(session.secondStepConfirmedAt)) throw new ApiError("SECOND_STEP_REQUIRED");
}

/** Whether `requireProof` would let them through. */
export function hasProof(session: Session): boolean {
  try {
    requireProof(session);
    return true;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}

export async function requireSession(request: Request): Promise<Session> {
  const session = await findSession(request.headers, { renew: true });
  if (!session) throw new ApiError("UNAUTHENTICATED");
  return session;
}

function refuse(step: SignInStep): never {
  const isSecondStep = step === "secondStep" || step === "setUpSecondStep";
  throw new ApiError(isSecondStep ? "SECOND_STEP_REQUIRED" : "PROFILE_INCOMPLETE");
}

/** Reads a session again after a step, from the same cookie. */
export async function refreshed(request: Request, { cookies }: Session): Promise<Session> {
  const session = await findSession(request.headers, { renew: false });
  // Another request signed the person out in between.
  if (!session) throw new ApiError("UNAUTHENTICATED");
  return { ...session, cookies };
}

/**
 * The columns that give a session a new token. An old copy of the cookie then stops working.
 * Save them with the change itself, then reply with `withNewToken`.
 */
export const newToken = () => ({ token: randomBytes(32).toString("base64url") });

/** The session after its token changed, with the cookie that carries the new one. */
export async function withNewToken(token: string): Promise<Session> {
  const { headers } = await signInLibrary().api.sendCookie({ body: { token }, headers: new Headers(), returnHeaders: true });
  const cookies = sessionCookies(headers);
  // Another request signed the person out in between.
  if (cookies.length === 0) throw new ApiError("UNAUTHENTICATED");
  return startedSession(cookies);
}

/** The session behind cookies that a reply is about to set. */
export async function startedSession(cookies: string[]): Promise<Session> {
  const pairs = cookies.map((cookie) => cookie.split(";", 1)[0]);
  const session = await findSession(new Headers({ Cookie: pairs.join("; ") }), { renew: false });
  if (!session) throw new Error("The session did not start");
  return { ...session, cookies };
}

/** Ends the session a request came with, if any. Returns the cookie that makes the browser forget it. */
export async function endSession(headers: Headers): Promise<string> {
  const { name, secure } = sessionCookie();
  if (headers.get("Cookie")?.includes(`${name}=`)) {
    const found = await readSession(headers, false);
    if (found) await signInDatabase().deleteFrom("identity.sessions").where("id", "=", found.session.id).execute();
  }
  return `${name}=; Max-Age=0; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax`;
}
