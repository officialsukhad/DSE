import "server-only";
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
  repeatedRegistrations: { most: 300, seconds: 15 * minute },
  differentDetails: { most: 10, seconds: hour },
  // High, because a whole class can share one connection. Search is the most work a visitor can ask of the database.
  searches: { most: 300, seconds: minute },
  // High, because every visit to a course page asks once, and a whole class can share one connection.
  enrolmentReads: { most: 600, seconds: minute },
  // Each asks the payment company for a page.
  paymentPages: { most: 30, seconds: hour },
  refundsAsked: { most: 20, seconds: hour },
  coupons: { most: 20, seconds: hour },
  // Each is read by a person.
  ticketsOpened: { most: 10, seconds: hour },
  ticketMessages: { most: 60, seconds: hour },
  // High, because a tutor sends the pictures of many questions in one evening.
  filesSent: { most: 300, seconds: hour },
  // Each asks the video company for a new video.
  videosSent: { most: 60, seconds: hour },
  // Each gives a new address of a player.
  playbacksStarted: { most: 120, seconds: hour },
  // Each keeps a paper of up to 150 questions.
  attemptsStarted: { most: 60, seconds: hour },
  // Changing, marking, blocking and reporting. New posts have limits of their own, in the database.
  communityChanges: { most: 200, seconds: hour },
  // Each search reads every order, and a name can be looked up in no other way.
  staffSearches: { most: 60, seconds: minute },
  // Each reads up to 5,000 rows of other people.
  filesTaken: { most: 60, seconds: hour },
  staffInvitations: { most: 30, seconds: hour },
  // Each can send 100 emails to people who may not know us.
  placesOffered: { most: 30, seconds: day },
  // High, because a school can check a whole class. A code cannot be guessed.
  certificateChecks: { most: 300, seconds: hour },
  // High, because a whole school can share one connection, and each page can show three.
  bannerEvents: { most: 3000, seconds: hour },
  feedbackSent: { most: 30, seconds: hour },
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

/** The same registration sent again, because its password is compared each time. */
export const repeatedRegistrations = (network: string): AttemptCount[] => [count("repeatedRegistrations", network)];

/** Names and phones that differ from the saved ones, because the reply says which part differs. */
export const differentDetails = (personId: string): AttemptCount[] => [count("differentDetails", personId)];

/** Invitations by one Super admin. The reply can show whose account an email is, so asking counts too. */
export const staffInvitations = (personId: string): AttemptCount[] => [count("staffInvitations", personId)];

/** Searches by visitors, who have no account to count by. */
export const searches = (network: string): AttemptCount[] => [count("searches", network)];

/** Places left on a course, which are never kept in a cache. */
export const enrolmentReads = (network: string): AttemptCount[] => [count("enrolmentReads", network)];

/** Coupon codes that one student tries, so that nobody finds one by guessing. */
export const couponsTried = (personId: string): AttemptCount[] => [count("coupons", personId)];

/** Checkouts and new tries at paying, by one student. */
export const paymentPages = (personId: string): AttemptCount[] => [count("paymentPages", personId)];

/** Searches for a student by one member of staff. */
export const staffSearches = (personId: string): AttemptCount[] => [count("staffSearches", personId)];

/** Invitations to places, and new licences, by one person. */
export const placesOffered = (personId: string): AttemptCount[] => [count("placesOffered", personId)];

/** Requests for a refund, by one student. */
export const refundsAsked = (personId: string): AttemptCount[] => [count("refundsAsked", personId)];

/** New tickets, and messages in them, by one student. */
export const ticketsOpened = (personId: string): AttemptCount[] => [count("ticketsOpened", personId)];
export const ticketMessages = (personId: string): AttemptCount[] => [count("ticketMessages", personId)];

/** Files that one person sends. */
export const filesSent = (personId: string): AttemptCount[] => [count("filesSent", personId)];

/** Uploads of a video, by one tutor. */
export const videosSent = (personId: string): AttemptCount[] => [count("videosSent", personId)];

/** Presses of play, by one student. */
export const playbacksStarted = (personId: string): AttemptCount[] => [count("playbacksStarted", personId)];

/** Tests and practice, by one student. */
export const attemptsStarted = (personId: string): AttemptCount[] => [count("attemptsStarted", personId)];

/** Emails to one address, whoever causes them. */
export const emailsTo = (email: string): AttemptCount[] => [count("emailsHourly", email), count("emailsDaily", email)];

/** Checks of a certificate's code, by visitors. */
export const certificateChecks = (network: string): AttemptCount[] => [count("certificateChecks", network)];

/** What one person does in the community, other than writing something new. */
export const communityChanges = (personId: string): AttemptCount[] => [count("communityChanges", personId)];

/** Files that one member of staff takes out. */
export const filesTaken = (personId: string): AttemptCount[] => [count("filesTaken", personId)];

/** Banners that were shown or pressed, by everyone at one place. */
export const bannerEvents = (network: string): AttemptCount[] => [count("bannerEvents", network)];

/** Mistakes, ratings and wishes that one person sends. */
export const feedbackSent = (personId: string): AttemptCount[] => [count("feedbackSent", personId)];
