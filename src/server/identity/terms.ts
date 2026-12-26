import "server-only";
import { readEnv } from "../env";
import { canSendMessages } from "../messages/messages";

/** Change a version whenever its text changes. Everyone is then asked again at their next sign-in. */
export const currentTerms = { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" };

/** Both need a code that reaches the person. */
export function isRecoveryOpen(): boolean {
  return Boolean(readEnv(process.env).AUTH_DATABASE_URL) && canSendMessages();
}

/** Real people cannot register until the client approves the texts. See decision 20 in docs/operations/decisions.md. */
export function isRegistrationOpen(): boolean {
  const { APP_ENV } = readEnv(process.env);
  const isDraft = Object.values(currentTerms).some((version) => version.startsWith("draft"));
  return isRecoveryOpen() && !(APP_ENV === "production" && isDraft);
}
