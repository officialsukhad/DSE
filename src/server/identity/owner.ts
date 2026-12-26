import "server-only";
import { signInDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { countEmail } from "../limits/emails";
import { sendMessage, type Notice } from "../messages/messages";

/** Tells the account's owner by email, in case someone else did it. `to` is for an address they no longer use. */
export function tellOwner(personId: string, kind: Notice, to?: string): void {
  afterReply("identity.messageFailed", async () => {
    const { email, language } = await signInDatabase()
      .selectFrom("identity.users")
      .select(["email", "language"])
      .where("id", "=", personId)
      .executeTakeFirstOrThrow();
    await countEmail("other", () => sendMessage({ channel: "email", to: to ?? email, language, kind }));
  });
}
