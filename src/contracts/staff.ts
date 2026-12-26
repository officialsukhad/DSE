import { z } from "zod";
import { pageSchema } from "./api";
import { emailSchema } from "./identity";
import { signedInWorkspaces, type SignedInWorkspace } from "./routes";

export type StaffWorkspace = Exclude<SignedInWorkspace, "student">;

/** The workspaces a Super admin can give. Student is not one, so a staff change never touches a learner's access. */
export const staffWorkspaces = signedInWorkspaces.filter(
  (workspace): workspace is StaffWorkspace => workspace !== "student",
);

const workspaceListSchema = z
  .array(z.enum(staffWorkspaces))
  .refine((list) => new Set(list).size === list.length, { error: "must not repeat a workspace" });

/** Kept in the audit log with the change. */
const reasonSchema = z.string().trim().min(1).max(500);

/** `POST /admin/staff/invitations`. Also gives access to someone who already has an account. */
export const inviteStaffRequestSchema = z.strictObject({
  email: emailSchema,
  workspaces: workspaceListSchema.min(1),
  reason: reasonSchema,
  /** False at first. True once the Super admin has seen whose existing account gets access. */
  confirmExistingAccount: z.boolean(),
});

/** `needsConfirmation` means that a verified account has this email. Nothing has been given yet. */
export const inviteStaffResponseSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("invited") }),
  z.strictObject({
    outcome: z.literal("needsConfirmation"),
    /** Null when that person has not given their name yet. */
    displayName: z.string().min(1).nullable(),
  }),
  z.strictObject({ outcome: z.literal("granted") }),
]);

/** `PUT /admin/staff/{id}/workspaces`. The full list. An empty one removes all staff access. */
export const setStaffWorkspacesRequestSchema = z.strictObject({
  workspaces: workspaceListSchema,
  /** The version last read. An older one is a `CONFLICT`. */
  version: z.int().positive(),
  reason: reasonSchema,
});

/** The reply to `PUT /admin/staff/{id}/workspaces`, and part of the list. */
export const staffMemberSchema = z.strictObject({
  kind: z.literal("member"),
  id: z.string().min(1),
  /** Null until an invited person gives their name. */
  displayName: z.string().min(1).nullable(),
  email: emailSchema,
  workspaces: workspaceListSchema,
  version: z.int().positive(),
});

export type StaffMember = z.infer<typeof staffMemberSchema>;

/** An open invitation. Used, ended and withdrawn ones are not listed. */
export const staffInvitationSchema = z.strictObject({
  kind: z.literal("invitation"),
  id: z.string().min(1),
  email: emailSchema,
  workspaces: workspaceListSchema.min(1),
  expiresAt: z.iso.datetime(),
});

export type StaffInvitation = z.infer<typeof staffInvitationSchema>;

/** `GET /admin/staff` */
export const staffResponseSchema = pageSchema(z.discriminatedUnion("kind", [staffMemberSchema, staffInvitationSchema]));
