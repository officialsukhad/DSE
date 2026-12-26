import "server-only";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { Kysely, PostgresDialect } from "kysely";
import { z } from "zod";
import { signInPool } from "../database/pool";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { log } from "../log";
import { hashPassword, verifyPassword } from "./passwords";

const day = 24 * 60 * 60;
/** A session ends this long after its last use. */
const idleSeconds = 7 * day;

const timestamps = { createdAt: "created_at", updatedAt: "updated_at" };

/** What Better Auth does only inside its own requests: starting a session without a password, and sending a changed one. */
const sessionStarter = {
  id: "session-starter",
  endpoints: {
    startSession: createAuthEndpoint.serverOnly(
      { method: "POST", body: z.object({ userId: z.uuid() }) },
      async (context) => {
        const { internalAdapter } = context.context;
        const user = await internalAdapter.findUserById(context.body.userId);
        if (!user) throw new Error("The account does not exist");
        const session = await internalAdapter.createSession(user.id);
        await setSessionCookie(context, { session, user });
        return { started: true };
      },
    ),
    /** Writes the cookie again for a session whose token has just changed. */
    sendCookie: createAuthEndpoint.serverOnly(
      { method: "POST", body: z.object({ token: z.string() }) },
      async (context) => {
        const found = await context.context.internalAdapter.findSession(context.body.token);
        // Another request ended it in between.
        if (!found) return { sent: false };
        await setSessionCookie(context, found);
        return { sent: true };
      },
    ),
  },
} satisfies BetterAuthPlugin;

/** `__Host-` makes browsers tie the cookie to this exact address over https. Local http cannot use it. */
export function sessionCookie() {
  const secure = readEnv(process.env).APP_ORIGIN.startsWith("https:");
  return { name: secure ? "__Host-dse_session" : "dse_session", secure };
}

function create() {
  const { APP_ORIGIN, AUTH_SECRET } = readEnv(process.env);
  if (!AUTH_SECRET) throw new ApiError("PROVIDER_UNAVAILABLE");
  const { name, secure } = sessionCookie();
  const db = new Kysely({ dialect: new PostgresDialect({ pool: signInPool() }) }).withSchema("identity");
  return betterAuth({
    baseURL: APP_ORIGIN,
    secret: AUTH_SECRET,
    telemetry: { enabled: false },
    // Its messages can hold an email address, so only the fact that something failed is kept.
    logger: { log: (level) => void (level === "error" && log("error", "identity.libraryFailed")) },
    database: { db, type: "postgres" },
    // Registration has its own steps, in registration.ts. This would create an account before the email is proven.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 1,
      maxPasswordLength: 128,
      password: { hash: hashPassword, verify: ({ hash, password }) => verifyPassword(hash, password) },
    },
    user: { modelName: "users", fields: { emailVerified: "email_verified", ...timestamps } },
    account: {
      modelName: "credentials",
      fields: { userId: "user_id", accountId: "account_id", providerId: "provider_id", ...timestamps },
    },
    session: {
      modelName: "sessions",
      fields: {
        userId: "user_id",
        expiresAt: "expires_at",
        ipAddress: "ip_address",
        userAgent: "user_agent",
        ...timestamps,
      },
      additionalFields: {
        detailsConfirmedAt: { type: "date", required: false, input: false, fieldName: "details_confirmed_at" },
        lastUsedAt: { type: "date", required: false, input: false, fieldName: "last_used_at" },
        passwordConfirmedAt: { type: "date", required: false, input: false, fieldName: "password_confirmed_at" },
        secondStepConfirmedAt: { type: "date", required: false, input: false, fieldName: "second_step_confirmed_at" },
        readyAt: { type: "date", required: false, input: false, fieldName: "ready_at" },
      },
      expiresIn: idleSeconds,
      updateAge: day,
      // A cached session would still work after it was ended.
      cookieCache: { enabled: false },
    },
    advanced: {
      database: {
        generateId: false,
        // It would ask for tables of features we do not use. The database tests cover the ones we do.
        validateSchema: false,
      },
      ipAddress: { disableIpTracking: true },
      cookiePrefix: "dse",
      useSecureCookies: false, // It adds another prefix. The attributes below set the real rule.
      cookies: { session_token: { name, attributes: { secure, httpOnly: true, sameSite: "lax", path: "/" } } },
    },
    plugins: [sessionStarter],
  });
}

let library: ReturnType<typeof create> | undefined;

/**
 * Better Auth checks passwords and manages sessions. Call its functions only from `src/server/identity/`.
 * Never pass a request to its `handler`: those addresses would skip our limits, errors and sign-in steps.
 */
export function signInLibrary(): ReturnType<typeof create> {
  return (library ??= create());
}
