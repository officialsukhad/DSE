import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MeasureKey } from "../../contracts/monitoring";
import { locales, type Locale } from "../../i18n/locales";
import { receiptIssuer } from "../commerce/rules";
import { guarded } from "../companies/guarded";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { traced } from "../tracing";

/** What an email says. The provider's templates hold the wording. */
type Content =
  | {
      readonly kind: "registrationCode" | "emailCode" | "recoveryCode" | "newEmailCode" | "secondStepCode";
      readonly code: string;
    }
  | { readonly kind: Notice }
  /** Says that a Super admin invited them, and links to `/recover`. It holds no code or other secret. */
  | { readonly kind: "staffInvitation" }
  | JobContent;

/** What a job may send. */
export type JobContent =
  /** Says what happened to an order, and links to it. The receipt is on that page. */
  | { readonly kind: OrderNotice; readonly orderId: string; readonly orderNumber: string }
  /** `ticketReply` says only that there is an answer, never what it says. `parentCall` says that support called their parent. */
  | { readonly kind: "ticketReply" | "parentCall"; readonly ticketId: string; readonly ticketNumber: string }
  /** A course that they wait for can be bought now. It links to the course. */
  | { readonly kind: "enrolmentOpen"; readonly slug: string; readonly title: string }
  /** Links to the announcement. One that is marketing also says how to stop them, with a link to the settings. */
  | { readonly kind: "announcement"; readonly announcementId: string; readonly title: string; readonly isMarketing: boolean }
  /** A policy changes on this day. It links to the page. */
  | { readonly kind: "policyChange"; readonly policy: string; readonly startsOn: string }
  /** Says only that there is an answer to a request about their data. */
  | { readonly kind: "dataRequestAnswered"; readonly requestId: string }
  /** Someone answered in a thread that they follow. It never says who, or what. */
  | { readonly kind: "communityReply"; readonly threadId: string }
  /** The study plan of this day, or of the week that began on it. It links to the plan and never says what is in it. */
  | { readonly kind: "planToday" | "planWeek"; readonly day: string }
  /** A course waits for whoever owns this address, from the former shop, as a gift or in a group. It links to My Courses and never says which course, or who paid. */
  | { readonly kind: "courseWaiting"; readonly from: "former" | "gift" | "group" | "school"; readonly isReminder: boolean }
  /** For the buyer of a gift. It links to the gift. */
  | { readonly kind: "giftAnswered"; readonly answer: "accepted" | "declined" | "expired" }
  /** For the student, with the same words as the notice on the site: `notifications.kind.subscriptionEnded`. It links to My Purchases. */
  | { readonly kind: "subscriptionEnded"; readonly reason: "paused"; readonly title: string }
  /** For staff who look after the site. It names the figure and links to the alert, and has nothing about a person. A rehearsal says in its first words that it is one. */
  | { readonly kind: "siteAlert"; readonly alertId: string; readonly measure: MeasureKey; readonly isRehearsal: boolean; readonly isReminder: boolean };

/** What happened to the order or to its money. Under review means that the money arrived and Finance decides what happens next. */
type OrderNotice = "orderPaid" | "orderUnderReview" | "refundPaid" | "refundRefused";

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
  | "secondStepRefused"
  /** A Super admin gave them staff access, changed it or removed all of it. */
  | "staffAccessGiven"
  | "staffAccessChanged"
  | "staffAccessRemoved"
  /** Their account and what belonged to it were deleted, on their request or because it was not used. Goes to the address that they had. */
  | "accountDeleted";

export type Message = Content & {
  readonly to: string;
  /** `both` is for someone whose language we do not know yet. */
  readonly language: Locale | "both";
  /** A UUID. Of two emails with the same one, only the first is sent. For an email that a job may send again. */
  readonly key?: string;
};

/** Each email ends with the seller's name, once for each language it is in. Empty in production until the details are set. */
export type SentMessage = Message & { readonly sellerNames: readonly string[] };

type Send = (message: SentMessage) => Promise<void>;

/**
 * Null when this server cannot send messages, so whatever needs one is switched off.
 * Brevo is not connected yet (record 0013). Its header `idempotencyKey` takes `key`, and it remembers one for 30 minutes. `src/server/limits/` limits how many codes a person or network can ask for.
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
  await guarded("email", 15_000, () => traced("messages.email", () => send({ ...message, sellerNames: sellerNames(message.language) })));
}

export function sellerNames(language: Message["language"]): string[] {
  const name = receiptIssuer()?.name;
  if (!name) return [];
  return (language === "both" ? locales : [language]).map((locale) => name[locale]);
}

/** Development and test only: `readEnv` refuses this setting anywhere else. Tests read the files. */
async function writeSimulated(directory: string, message: SentMessage): Promise<void> {
  await mkdir(directory, { recursive: true });
  const { key = randomUUID() } = message;
  if ((await readdir(directory)).some((name) => name.endsWith(`-${key}.json`))) return;
  const name = `${Date.now()}-${key}`;
  // Renaming last means that nobody can read half a file.
  await writeFile(join(directory, `${name}.partial`), JSON.stringify(message));
  await rename(join(directory, `${name}.partial`), join(directory, `${name}.json`));
}
