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
  | {
      readonly kind: "registrationCode" | "emailCode" | "phoneCode" | "recoveryCode" | "newEmailCode" | "secondStepCode";
      readonly code: string;
    }
  | { readonly kind: Notice };

/** Tells an account's owner what happened, in case it was someone else. It never holds a code. */
export type Notice =
  /** Someone tried to register with an email that has an account. */
  | "alreadyRegistered"
  /** Someone tried to change their own email to one that has an account. */
  | "emailInUse"
  /** The person's name or phone changed. */
  | "detailsChanged"
  | "passwordChanged"
  /** Goes to the old address. */
  | "emailChanged"
  /** The parent's name or phone was saved, changed or removed. Say how to report it. */
  | "parentContactChanged"
  | "secondStepOn"
  /** One of the backup codes was used, so it no longer works. */
  | "backupCodeUsed"
  /** Too many wrong second-step codes. Whoever typed them knows the password. */
  | "secondStepRefused";

export type Message = Content & {
  readonly channel: "email" | "sms";
  readonly to: string;
  readonly language: Locale;
};

type Send = (message: Message) => Promise<void>;

/**
 * Null when this server cannot send messages, so whatever needs one is switched off.
 * No real provider is chosen yet. `src/server/limits/` limits how many codes a person, phone or network can ask for.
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
