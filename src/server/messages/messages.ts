import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locale } from "../../i18n/locales";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { traced } from "../tracing";

/** What a message says. The provider's templates hold the wording. */
type Content =
  | { readonly kind: "registrationCode" | "emailCode" | "phoneCode"; readonly code: string }
  /** Someone tried to register with an email that has an account. It holds no code. */
  | { readonly kind: "alreadyRegistered" }
  /** The person's name or phone changed. */
  | { readonly kind: "detailsChanged" };

export type Message = Content & {
  readonly channel: "email" | "sms";
  readonly to: string;
  readonly language: Locale;
};

type Send = (message: Message) => Promise<void>;

/**
 * Null when this server cannot send messages, so whatever needs one is switched off.
 * No real provider is chosen yet. Before adding one, S02.3 must limit how many codes a person, phone or network can ask for.
 */
function sender(): Send | null {
  const directory = readEnv(process.env).SIMULATED_MESSAGES_DIR;
  return directory ? (message) => writeSimulated(directory, message) : null;
}

export function canSendMessages(): boolean {
  return sender() !== null;
}

export async function sendMessage(message: Message): Promise<void> {
  const send = sender();
  if (!send) throw new ApiError("PROVIDER_UNAVAILABLE");
  await traced(message.channel === "sms" ? "messages.sms" : "messages.email", () => send(message));
}

/** Development and test only: `readEnv` refuses this setting anywhere else. Tests read the files. */
async function writeSimulated(directory: string, message: Message): Promise<void> {
  await mkdir(directory, { recursive: true });
  const name = `${Date.now()}-${randomUUID()}`;
  // Renaming last means that nobody can read half a file.
  await writeFile(join(directory, `${name}.partial`), JSON.stringify(message));
  await rename(join(directory, `${name}.partial`), join(directory, `${name}.json`));
}
