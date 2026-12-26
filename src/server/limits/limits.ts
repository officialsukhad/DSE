import "server-only";
import { readEnv } from "../env";
import { keyed } from "../keyed";
import type { AttemptCount } from "./attempts";

const minute = 60;
const hour = 60 * minute;
const day = 24 * hour;

/** Every limit, in one place. Reaching one means waiting for its window to end, never a locked account. */
const limits = {
  // Someone at one place guessing one person's password.
  passwordByEmailAndNetwork: { most: 10, seconds: 15 * minute },
  // The same from many places at once.
  passwordByEmail: { most: 50, seconds: day },
  // Many people's passwords from one place. High, because a whole class can share one connection.
  passwordByNetwork: { most: 300, seconds: 15 * minute },
  secondStepQuick: { most: 5, seconds: 15 * minute },
  secondStepDaily: { most: 20, seconds: day },
  emailsHourly: { most: 5, seconds: hour },
  emailsDaily: { most: 10, seconds: day },
  emailsByNetwork: { most: 100, seconds: hour },
  smsByPerson: { most: 5, seconds: day },
  // Families share phones.
  smsByPhone: { most: 10, seconds: day },
  smsByNetwork: { most: 50, seconds: hour },
  repeatedRegistrations: { most: 300, seconds: 15 * minute },
  differentDetails: { most: 10, seconds: hour },
  staffInvitations: { most: 30, seconds: hour },
} as const;

function count(name: keyof typeof limits, ...who: string[]): AttemptCount {
  const { most, seconds } = limits[name];
  return { key: keyed("attempts", name, ...who), most, endsAt: new Date(Date.now() + seconds * 1000) };
}

/** Wrong passwords, at sign-in or when confirming it later. An email with no account counts the same way. */
export const passwordAttempts = (email: string, network: string): AttemptCount[] => [
  count("passwordByEmailAndNetwork", email, network),
  count("passwordByEmail", email),
  count("passwordByNetwork", network),
];

/** The ones that belong to an email. Setting a new password through recovery clears them. */
export const passwordAttemptsOfOwner = (email: string, network: string): AttemptCount[] =>
  passwordAttempts(email, network).slice(0, 2);

/** Wrong authenticator and backup codes. */
export const secondStepAttempts = (personId: string): AttemptCount[] => [
  count("secondStepQuick", personId),
  count("secondStepDaily", personId),
];

/** Codes sent by email. */
export const emailsSent = (email: string, network: string): AttemptCount[] => [
  ...emailsTo(email),
  count("emailsByNetwork", network),
];

/** Codes sent by SMS, which cost money. The last one is the total for everyone. */
export const smsSent = (personId: string, phone: string, network: string): AttemptCount[] => [
  count("smsByPerson", personId),
  count("smsByPhone", phone),
  count("smsByNetwork", network),
  { key: keyed("attempts", "smsTotal"), most: readEnv(process.env).SMS_DAILY_LIMIT ?? 200, endsAt: nextHongKongMidnight() },
];

/** The same registration sent again, because its password is compared each time. */
export const repeatedRegistrations = (network: string): AttemptCount[] => [count("repeatedRegistrations", network)];

/** Names and phones that differ from the saved ones, because the reply says which part differs. */
export const differentDetails = (personId: string): AttemptCount[] => [count("differentDetails", personId)];

/** Invitations by one Super admin. The reply can show whose account an email is, so asking counts too. */
export const staffInvitations = (personId: string): AttemptCount[] => [count("staffInvitations", personId)];

/** Emails to one address, whoever causes them. */
export const emailsTo = (email: string): AttemptCount[] => [count("emailsHourly", email), count("emailsDaily", email)];

/** Hong Kong is 8 hours ahead all year. */
export function nextHongKongMidnight(now = Date.now()): Date {
  const ahead = 8 * hour * 1000;
  return new Date((Math.floor((now + ahead) / (day * 1000)) + 1) * day * 1000 - ahead);
}
