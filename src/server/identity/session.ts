import "server-only";
import { isAPIError } from "better-auth/api";
import type { SignInStep, Viewer } from "../../contracts/viewer";
import { asPerson, signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { sessionCookie, signInLibrary } from "./better-auth";
import { displayName } from "./details";
import { currentTerms } from "./terms";

/** However often it is used, a session ends this long after it started. */
const longestSession = 30 * 24 * 60 * 60 * 1000;

export interface Session {
  readonly id: string;
  readonly personId: string;
  readonly viewer: Viewer;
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
  if (session.createdAt.getTime() + longestSession <= Date.now()) {
    await signInDatabase().deleteFrom("identity.sessions").where("id", "=", session.id).execute();
    return null;
  }
  const viewer = await buildViewer(user, session);
  if (viewer.nextStep === null && !session.readyAt) {
    // From now on nothing is asked again in this session, even if the terms change.
    await signInDatabase()
      .updateTable("identity.sessions")
      .set({ readyAt: new Date() })
      .where("id", "=", session.id)
      .execute();
  }
  return { id: session.id, personId: user.id, viewer, cookies };
}

async function readSession(headers: Headers, renew: boolean) {
  try {
    const { response, headers: reply } = await signInLibrary().api.getSession({
      headers: new Headers({ Cookie: headers.get("Cookie") ?? "" }),
      query: { disableRefresh: !renew },
      returnHeaders: true,
    });
    return response && { ...response, cookies: sessionCookies(reply) };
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
  readonly detailsConfirmedAt?: Date | null;
  readonly readyAt?: Date | null;
}

async function buildViewer(
  { id, emailVerified }: { readonly id: string; readonly emailVerified: boolean },
  { detailsConfirmedAt, readyAt }: SessionState,
): Promise<Viewer> {
  const { profile, phone, access, accepted } = await asPerson(id, async (transaction) => ({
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
  const hasAccepted = (["terms", "privacy"] as const).every((kind) =>
    accepted.some((consent) => consent.kind === kind && consent.version === currentTerms[kind]),
  );

  // The order of docs/contracts/s02-web-proposal.md. S02.3 adds the staff second step after the email.
  function findStep(): SignInStep | null {
    if (readyAt) return null;
    if (!emailVerified) return "verifyEmail";
    if (!hasAccepted) return "acceptTerms";
    if (!profile || !detailsConfirmedAt) return "confirmDetails";
    if (!phone?.verifiedNumber || phone.pendingNumber) return "verifyPhone";
    return null;
  }

  const nextStep = findStep();
  const isReady = nextStep === null;
  return {
    id,
    displayName: isReady && profile ? displayName(profile, profile.nameOrder) : null,
    profileComplete: Boolean(profile && phone?.verifiedNumber),
    nextStep,
    workspaces: isReady ? access.map(({ workspace }) => workspace) : [],
    // Students need none. S02.5 adds what staff may do.
    permissions: [],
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
