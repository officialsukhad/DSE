import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { nameOrderSchema } from "../../contracts/identity";
import type {
  inviteStaffRequestSchema,
  inviteStaffResponseSchema,
  setStaffWorkspacesRequestSchema,
  StaffInvitation,
  StaffMember,
  staffResponseSchema,
  StaffWorkspace,
} from "../../contracts/staff";
import { asPerson } from "../database/access";
import { ApiError } from "../http/api-error";
import { requestId } from "../http/request-id";
import { limitUses } from "../limits/attempts";
import { countEmail } from "../limits/emails";
import { emailsTo, staffInvitations } from "../limits/limits";
import { log } from "../log";
import { canSendMessages, sendMessage } from "../messages/messages";
import { fingerprint, isUuid, requestKey } from "./codes";
import { displayName } from "./details";
import { tellOwner } from "./owner";
import { requireProof, type Session } from "./session";

/**
 * Staff access, for someone with `role.grant`. The functions in the database do the work: each one checks again that
 * the person is a Super admin, and writes the audit record with the change. Nothing else can give staff access.
 */
async function call<Row>(personId: string, query: ReturnType<typeof sql<Row>>): Promise<Row[]> {
  try {
    return await asPerson(personId, async (transaction) => (await query.execute(transaction)).rows);
  } catch (error) {
    // Another Super admin removed this one a moment ago.
    if ((error as { code?: unknown } | null)?.code === "DS403") throw new ApiError("FORBIDDEN", { cause: error });
    throw error;
  }
}

type SavedName =
  | { readonly firstName: string; readonly lastName: string | null; readonly nameOrder: z.infer<typeof nameOrderSchema> }
  | { readonly firstName: null };

type Listed = { readonly id: string; readonly email: string; readonly addedAt: Date } & SavedName &
  (
    | { readonly kind: "member"; readonly workspaces: StaffWorkspace[]; readonly version: number }
    | { readonly kind: "invitation"; readonly workspaces: StaffWorkspace[]; readonly expiresAt: Date }
  );

/** Null until the person has given their name. */
const nameOf = (saved: SavedName) => (saved.firstName === null ? null : displayName(saved, saved.nameOrder));

function toMember(row: Extract<Listed, { kind: "member" }>): StaffMember {
  const { id, email, workspaces, version } = row;
  return { kind: "member", id, displayName: nameOf(row), email, workspaces, version };
}

const toInvitation = ({ id, email, workspaces, expiresAt }: Extract<Listed, { kind: "invitation" }>): StaffInvitation => ({
  kind: "invitation",
  id,
  email,
  workspaces,
  expiresAt: expiresAt.toISOString(),
});

/** Staff and open invitations together, newest first. */
export async function listStaff(
  { personId }: Session,
  { cursor, limit }: z.infer<typeof pageQuerySchema>,
): Promise<z.infer<typeof staffResponseSchema>> {
  const before = cursor === undefined ? null : readCursor(cursor);
  const rows = await call(
    personId,
    sql<Listed>`select * from app.list_staff(${before?.addedAt ?? null}, ${before?.id ?? null}, ${limit + 1})`,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => (row.kind === "member" ? toMember(row) : toInvitation(row))),
    nextCursor: rows.length > limit && last ? `${last.addedAt.getTime()}.${last.id}` : null,
  };
}

function readCursor(cursor: string): { addedAt: Date; id: string } {
  const [time = "", id = ""] = cursor.split(".");
  if (!/^\d{1,15}$/.test(time) || !isUuid(id)) {
    throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "cursor", code: "INVALID_FORMAT" }] });
  }
  return { addedAt: new Date(Number(time)), id };
}

type Invited = {
  readonly outcome: "invited" | "granted" | "needsConfirmation" | "own" | "conflict";
  /** The invitation or person to send an email about. Null when nothing changed. */
  readonly notified: string | null;
} & SavedName;

/** Invites a new person, or gives access to someone whose account the Super admin has confirmed. */
export async function inviteStaff(
  session: Session,
  { email: typed, workspaces, reason, confirmExistingAccount }: z.infer<typeof inviteStaffRequestSchema>,
  idempotencyKey: string,
): Promise<z.infer<typeof inviteStaffResponseSchema>> {
  requireProof(session);
  const { personId } = session;
  const email = typed.toLowerCase();
  const key = requestKey("staff", personId, idempotencyKey);
  const body = fingerprint(email, [...workspaces].sort().join(), reason, String(confirmExistingAccount));
  const earlier = await asPerson(personId, (transaction) =>
    transaction.selectFrom("app.staffRequests").select(["fingerprint", "outcome"]).where("key", "=", key).executeTakeFirst(),
  );
  if (earlier) {
    if (earlier.fingerprint !== body) throw new ApiError("CONFLICT");
    return { outcome: earlier.outcome };
  }
  if (!canSendMessages()) throw new ApiError("PROVIDER_UNAVAILABLE");

  const save = async () => {
    const [saved] = await call(
      personId,
      sql<Invited>`
        select * from app.invite_staff(
          ${email}, ${workspaces}::text[], ${reason}, ${confirmExistingAccount}, ${key}, ${body}, ${requestId()}
        )
      `,
    );
    if (saved!.outcome === "invited" && saved!.notified) await sendInvitation(personId, email, saved!.notified);
    return saved!;
  };
  const invited = await limitUses(staffInvitations(personId), () =>
    limitUses(
      emailsTo(email),
      // The email about access that is given at once is counted when it is sent.
      () => countEmail("other", save, ({ outcome, notified }) => outcome === "invited" && notified !== null),
      ({ notified }) => notified !== null,
    ),
  );
  switch (invited.outcome) {
    case "own":
      throw new ApiError("ACTION_FORBIDDEN");
    case "conflict":
      throw new ApiError("CONFLICT");
    case "needsConfirmation":
      return { outcome: "needsConfirmation", displayName: nameOf(invited) };
    case "granted":
      if (invited.notified) tellOwner(invited.notified, "staffAccessGiven");
      return { outcome: "granted" };
    case "invited":
      return { outcome: "invited" };
  }
}

/** Sent before the reply, so that the Super admin learns if it failed. Then nothing stays, and trying again can work. */
async function sendInvitation(personId: string, email: string, invitationId: string): Promise<void> {
  try {
    await sendMessage({ channel: "email", to: email, language: "both", kind: "staffInvitation" });
  } catch (error) {
    log("error", "staff.invitationFailed", {}, error);
    await call(personId, sql`select app.end_unsent_invitation(${invitationId}, ${requestId()})`);
    throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  }
}

/** Needs no password, so that a mistake can be undone quickly. */
export async function withdrawInvitation({ personId }: Session, id: string): Promise<void> {
  if (!isUuid(id)) throw new ApiError("NOT_FOUND");
  const [result] = await call(
    personId,
    sql<{ outcome: "withdrawn" | "used" | "missing" }>`
      select app.withdraw_staff_invitation(${id}, ${requestId()}) as outcome
    `,
  );
  if (result!.outcome === "missing") throw new ApiError("NOT_FOUND");
  if (result!.outcome === "used") throw new ApiError("CONFLICT");
}

/** Saves the full list of someone's staff workspaces. It counts from their next request, in every session. */
export async function setStaffWorkspaces(
  session: Session,
  id: string,
  { workspaces, version, reason }: z.infer<typeof setStaffWorkspacesRequestSchema>,
): Promise<StaffMember> {
  requireProof(session);
  if (!isUuid(id)) throw new ApiError("NOT_FOUND");
  const { personId } = session;
  const [result] = await call(
    personId,
    sql<{ outcome: "changed" | "unchanged" | "own" | "conflict" | "missing" }>`
      select app.change_staff_access(${id}, ${workspaces}::text[], ${version}, ${reason}, ${requestId()}) as outcome
    `,
  );
  const { outcome } = result!;
  if (outcome === "own") throw new ApiError("ACTION_FORBIDDEN");
  if (outcome === "conflict") throw new ApiError("CONFLICT");
  if (outcome === "missing") throw new ApiError("NOT_FOUND");
  if (outcome === "changed") tellOwner(id, workspaces.length > 0 ? "staffAccessChanged" : "staffAccessRemoved");
  const [member] = await call(
    personId,
    sql<Extract<Listed, { kind: "member" }>>`select * from app.read_staff_member(${id})`,
  );
  return toMember(member!);
}
