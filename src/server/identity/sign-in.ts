import "server-only";
import { setTimeout as wait } from "node:timers/promises";
import { isAPIError } from "better-auth/api";
import { signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { limitGuesses } from "../limits/attempts";
import { passwordAttempts } from "../limits/limits";
import { networkOf } from "../limits/network";
import { signInLibrary } from "./better-auth";
import { hashPassword, usesCurrentSettings } from "./passwords";
import { endSession, sessionCookies, startedSession, type Session } from "./session";

/**
 * A refused sign-in never answers sooner than this. Checking a known email takes a few milliseconds longer,
 * which would otherwise show who has an account.
 */
export const shortestRefusal = 400;

export async function signIn(headers: Headers, typedEmail: string, password: string): Promise<Session> {
  const email = typedEmail.toLowerCase();
  const { reply, userId } = await limitGuesses(passwordAttempts(email, networkOf(headers)), () =>
    checkPassword(headers, email, password),
  );
  await upgradeHash(userId, password);
  await signInDatabase()
    .deleteFrom("identity.sessions")
    .where("userId", "=", userId)
    .where("expiresAt", "<", new Date())
    .execute();
  // The browser is about to forget the session it had, so nobody could end it later.
  await endSession(headers);
  return startedSession(sessionCookies(reply));
}

async function checkPassword(headers: Headers, email: string, password: string) {
  const started = performance.now();
  try {
    const result = await signInLibrary().api.signInEmail({
      body: { email, password },
      headers: new Headers({ "User-Agent": headers.get("User-Agent") ?? "" }),
      returnHeaders: true,
    });
    return { reply: result.headers, userId: result.response.user.id };
  } catch (error) {
    if (!isAPIError(error) || error.status !== "UNAUTHORIZED") throw error;
    await wait(Math.max(0, shortestRefusal - (performance.now() - started)));
    throw new ApiError("SIGN_IN_FAILED");
  }
}

/** Hashes the password again if ours was made with weaker settings. This is the only moment we have it. */
async function upgradeHash(userId: string, password: string): Promise<void> {
  const database = signInDatabase();
  const { password: old } = await database
    .selectFrom("identity.credentials")
    .select("password")
    .where("userId", "=", userId)
    .executeTakeFirstOrThrow();
  if (usesCurrentSettings(old)) return;
  await database
    .updateTable("identity.credentials")
    .set({ password: await hashPassword(password), updatedAt: new Date() })
    .where("userId", "=", userId)
    // Not if the password changed meanwhile.
    .where("password", "=", old)
    .execute();
}
