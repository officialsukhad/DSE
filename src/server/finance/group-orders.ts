import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { paymentPageSchema } from "../../contracts/commerce";
import type {
  addGiftRequestSchema, addGroupRequestSchema, addLicenceRequestSchema, answerInvitationRequestSchema, cancelGiftRequestSchema, CourseGroup, courseGroupsResponseSchema, CourseInvitation,
  courseInvitationsResponseSchema, Gift, giftsResponseSchema, GroupMember, groupMembersResponseSchema, inviteMembersRequestSchema, ManagedGroup, managedGroupActionRequestSchema, managedGroupsQuerySchema,
  managedGroupsResponseSchema, PlaceQuote, placeQuoteRequestSchema, removeMemberRequestSchema,
} from "../../contracts/group-orders";
import { closeEndedPages, pageOf } from "../commerce/checkout";
import { holdMinutes, offersGifts, offersGroups, offersLicences } from "../commerce/rules";
import { asSignedIn } from "../database/signed-in";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { fingerprint } from "../identity/codes";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { keyed } from "../keyed";
import { requireMayBuy } from "../launch/gate";
import { limitUses } from "../limits/attempts";
import { paymentPages, placesOffered } from "../limits/limits";
import { once } from "../publishing/once";

/**
 * Gifts, group places and school licences. All are off until the client has written their terms. The database holds the
 * rules: whoever pays gets no access, and only the answer of the other person is ever shown to them.
 */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type PageQuery = z.infer<typeof pageQuerySchema>;
type Dated<Row, Key extends string> = Row & { readonly [Name in Key]: Date };

/** Every request about one that is off is refused before anything is read. */
function need(...offered: readonly boolean[]): void {
  if (!offered.includes(true)) throw new ApiError("FEATURE_UNAVAILABLE");
}

/** Newest first, from one of the functions that show a person only what is theirs. */
async function pageFrom<Row extends { readonly id: string }, Item>(
  database: Database,
  { cursor, limit }: PageQuery,
  name: string,
  from: RawBuilder<unknown>,
  at: keyof Row & string,
  toItem: (row: Row) => Item,
) {
  const cursors = pageCursors(name);
  const after = cursors.read(cursor);
  const { rows } = await sql<Row>`
    select * from ${from} where ${after ? sql`(${sql.ref(at.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`))}, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
    order by ${sql.ref(at)} desc, id desc limit ${limit + 1}
  `.execute(database);
  return cursors.page(rows, limit, (row) => ({ value: (row[at] as Date).getTime(), id: row.id }), toItem);
}

async function findIn<Row>(database: Database, from: RawBuilder<unknown>, id: string): Promise<Row> {
  const { rows } = await sql<Row>`select * from ${from} where id = ${id}`.execute(database);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

// ---- The price before paying, and paying ----

interface SavedQuote {
  readonly title: PlaceQuote["course"]["title"];
  readonly eachCents: number;
  readonly accessDays: number;
  readonly acceptBy: string;
  readonly terms: string;
  /** Everything that the buyer agrees to. */
  readonly basis: string;
}

const needPurchase = (kind: "gift" | "group") => need(kind === "gift" ? offersGifts() : offersGroups());
const quoteOf = (personId: string, basis: string) => keyed("placeQuote", personId, basis);

async function findQuote(database: Database, kind: "gift" | "group", courseId: string, places: number): Promise<SavedQuote> {
  const { rows } = await sql<{ quote: SavedQuote }>`select app.place_quote(${kind}, ${courseId}, ${places}) as quote`.execute(database);
  return rows[0]!.quote;
}

export function quotePlaces(session: Session, body: z.infer<typeof placeQuoteRequestSchema>): Promise<PlaceQuote> {
  needPurchase(body.kind);
  const places = body.kind === "gift" ? 1 : body.places;
  return asSignedIn(session, async (transaction) => {
    await requireMayBuy(transaction, session.personId, body.kind);
    const { title, eachCents, accessDays, acceptBy, terms, basis } = await findQuote(transaction, body.kind, body.courseId, places);
    return { quote: quoteOf(session.personId, basis), course: { id: body.courseId, title }, places, currency: "HKD", eachCents, totalCents: eachCents * places, accessDays, acceptBy, terms };
  });
}

interface Purchase {
  readonly kind: "gift" | "group";
  readonly quote: string;
  readonly courseId: string;
  readonly places: number;
  /** Of a gift. */
  readonly email: string | null;
  /** The message with a gift, or the name of a group. */
  readonly words: string | null;
}

/** An unpaid order and its payment page. The same key gives the same order, also when the price has changed since. */
async function buy(session: Session, { kind, quote, courseId, places, email, words }: Purchase, typedKey: string): Promise<z.infer<typeof paymentPageSchema>> {
  needPurchase(kind);
  const key = keyed("placeOrder", session.personId, typedKey);
  const mark = fingerprint(kind, quote, courseId, String(places), JSON.stringify([email, words]));
  return limitUses(paymentPages(session.personId), async () => {
    const { orderId, isRepeat } = await asSignedIn(session, async (transaction) => {
      const { rows: earlier } = await sql<{ id: string | null }>`select app.earlier_order(${key}, ${mark}) as id`.execute(transaction);
      if (earlier[0]!.id) return { orderId: earlier[0]!.id, isRepeat: true };
      await requireMayBuy(transaction, session.personId, kind);
      const { basis } = await findQuote(transaction, kind, courseId, places);
      if (quoteOf(session.personId, basis) !== quote) throw new ApiError("CONFLICT");
      // It locks the student, then compares everything with `basis` once more.
      const { rows } = await sql<{ id: string }>`
        select app.order_places(${kind}, ${courseId}, ${places}, ${basis}, ${email}, ${words}, ${key}, ${mark}, ${`${holdMinutes} minutes`}::interval) as id
      `.execute(transaction);
      return { orderId: rows[0]!.id, isRepeat: false };
    });
    if (!isRepeat) closeEndedPages(session);
    return pageOf(session, orderId, isRepeat);
  });
}

// ---- Gifts ----

type GiftRow = Dated<Omit<Gift, "createdAt">, "createdAt">;
const gifts = sql`app.list_gifts()`;
const toGift = ({ createdAt, ...gift }: GiftRow): Gift => ({ ...gift, createdAt: createdAt.toISOString() });

export const addGift = (session: Session, { quote, courseId, email, message }: z.infer<typeof addGiftRequestSchema>, key: string) =>
  buy(session, { kind: "gift", quote, courseId, places: 1, email, words: message }, key);

export function listGifts(session: Session, query: PageQuery): Promise<z.infer<typeof giftsResponseSchema>> {
  need(offersGifts());
  return asSignedIn(session, (transaction) => pageFrom(transaction, query, "gifts", gifts, "createdAt", toGift));
}

/** Asks for the money back, as in S04. Nobody can accept it any more, and Finance decides. */
export function cancelGift(session: Session, id: string, { version }: z.infer<typeof cancelGiftRequestSchema>, key: string): Promise<Gift> {
  need(offersGifts());
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "gifts.cancel", key, body: [id, version] }, async () => {
      await sql`select app.cancel_gift(${id}, ${version})`.execute(transaction);
      return id;
    });
    return toGift(await findIn<GiftRow>(transaction, gifts, id));
  });
}

// ---- What waits for a person ----

type InvitationRow = Dated<CourseInvitation, "sentAt">;
const invitations = sql`app.list_invitations()`;
const toInvitation = ({ id, version, kind, from, message, courses, accessDays, endsOn, acceptBy, state, alreadyHasIt }: InvitationRow): CourseInvitation => ({
  id, version, kind, from, message, courses, accessDays, endsOn, acceptBy, state, alreadyHasIt,
});
const needAny = () => need(offersGifts(), offersGroups(), offersLicences());

export function listInvitations(session: Session, query: PageQuery): Promise<z.infer<typeof courseInvitationsResponseSchema>> {
  needAny();
  return asSignedIn(session, (transaction) => pageFrom(transaction, query, "courseInvitations", invitations, "sentAt", toInvitation));
}

export async function answerInvitation(session: Session, id: string, { version, answer }: z.infer<typeof answerInvitationRequestSchema>, key: string): Promise<CourseInvitation> {
  needAny();
  const invitation = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "courseInvitations.answer", key, body: [id, version, answer] }, async () => {
      await sql`select app.answer_invitation(${id}, ${version}, ${answer === "accept"}, ${requestId()})`.execute(transaction);
      return id;
    });
    return toInvitation(await findIn<InvitationRow>(transaction, invitations, id));
  });
  // Whoever gave it hears about a no.
  afterReply("jobs.failed", wakeJobs);
  return invitation;
}

// ---- Groups and schools ----

type GroupRow = Dated<Omit<CourseGroup, "createdAt">, "createdAt">;
const groups = sql`app.list_groups()`;
const toGroup = ({ id, version, kind, name, courses, places, used, state, startsOn, endsOn, acceptBy, totalCents, createdAt, canInvite }: GroupRow): CourseGroup => ({
  id, version, kind, name, courses, places, used, state, startsOn, endsOn, acceptBy, totalCents, createdAt: createdAt.toISOString(), canInvite,
});
const needGroups = () => need(offersGroups(), offersLicences());

export const addGroup = (session: Session, { quote, courseId, places, name }: z.infer<typeof addGroupRequestSchema>, key: string) =>
  buy(session, { kind: "group", quote, courseId, places, email: null, words: name }, key);

export function listGroups(session: Session, query: PageQuery): Promise<z.infer<typeof courseGroupsResponseSchema>> {
  needGroups();
  return asSignedIn(session, (transaction) => pageFrom(transaction, query, "courseGroups", groups, "createdAt", toGroup));
}

export function readGroup(session: Session, id: string): Promise<CourseGroup> {
  needGroups();
  return asSignedIn(session, async (transaction) => toGroup(await findIn<GroupRow>(transaction, groups, id)));
}

type MemberRow = Dated<Omit<GroupMember, "invitedAt">, "invitedAt">;
const membersOf = (groupId: string) => sql`app.list_members(${groupId})`;
const toMember = ({ invitedAt, ...member }: MemberRow): GroupMember => ({ ...member, invitedAt: invitedAt.toISOString() });

export function listMembers(session: Session, groupId: string, query: PageQuery): Promise<z.infer<typeof groupMembersResponseSchema>> {
  needGroups();
  return asSignedIn(session, async (transaction) => {
    await findIn(transaction, groups, groupId);
    return pageFrom(transaction, query, `groupMembers:${groupId}`, membersOf(groupId), "invitedAt", toMember);
  });
}

/** All or none. The reply is the same whether or not any of them has an account. */
export async function inviteMembers(session: Session, id: string, { version, emails }: z.infer<typeof inviteMembersRequestSchema>, key: string): Promise<CourseGroup> {
  needGroups();
  const group = await limitUses(placesOffered(session.personId), () =>
    asSignedIn(session, async (transaction) => {
      await once(transaction, { personId: session.personId, kind: "courseGroups.invite", key, body: [id, version, emails] }, async () => {
        await sql`select app.invite_members(${id}, ${version}, ${emails})`.execute(transaction);
        return id;
      });
      return toGroup(await findIn<GroupRow>(transaction, groups, id));
    }),
  );
  afterReply("jobs.failed", wakeJobs);
  return group;
}

export function removeMember(session: Session, groupId: string, id: string, { version }: z.infer<typeof removeMemberRequestSchema>, key: string): Promise<GroupMember> {
  needGroups();
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "courseGroups.removeMember", key, body: [groupId, id, version] }, async () => {
      await sql`select app.remove_member(${groupId}, ${id}, ${version})`.execute(transaction);
      return id;
    });
    return toMember(await findIn<MemberRow>(transaction, membersOf(groupId), id));
  });
}

// ---- By staff ----

type ManagedRow = GroupRow & { readonly contactName: string | null; readonly contactEmail: string; readonly agreement: string | null; readonly actions: ManagedGroup["actions"] };
const managed = sql`app.list_managed_groups()`;
const toManaged = ({ contactName, contactEmail, agreement, actions, ...group }: ManagedRow): ManagedGroup => ({
  group: toGroup(group),
  contact: { name: contactName, email: contactEmail },
  agreement,
  actions,
});

export function listManagedGroups(session: Session, { kind, state, ...query }: z.infer<typeof managedGroupsQuerySchema>): Promise<z.infer<typeof managedGroupsResponseSchema>> {
  needAny();
  const from = sql`(select * from ${managed} where ${kind ? sql`kind = ${kind}` : sql`true`} and ${state ? sql`state = ${state}` : sql`true`}) known`;
  return asSignedIn(session, (transaction) => pageFrom(transaction, query, `managedGroups:${kind}:${state}`, from, "createdAt", toManaged));
}

export function addLicence(session: Session, body: z.infer<typeof addLicenceRequestSchema>, key: string): Promise<ManagedGroup> {
  need(offersLicences());
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "managedGroups.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_licence(${JSON.stringify(body)}::jsonb, ${hasProof(session)}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return toManaged(await findIn<ManagedRow>(transaction, managed, id));
  });
}

export async function actOnGroup(session: Session, id: string, body: z.infer<typeof managedGroupActionRequestSchema>, key: string): Promise<ManagedGroup> {
  needGroups();
  const [paidOn, reference, reason] = body.action === "confirmPayment" ? [body.paidOn, body.bankReference, null] : [null, null, body.reason];
  const group = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "managedGroups.act", key, body: [id, body] }, async () => {
      await sql`select app.act_on_group(${id}, ${body.action}, ${body.version}, ${paidOn}, ${reference}, ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    });
    return toManaged(await findIn<ManagedRow>(transaction, managed, id));
  });
  afterReply("jobs.failed", wakeJobs);
  return group;
}
