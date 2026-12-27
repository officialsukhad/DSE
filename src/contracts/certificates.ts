import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";

/** Certificates of completion and achievements. A certificate says that a course was finished, and nothing about a grade. */

const id = z.uuid();
const text = z.string().min(1);
export const certificateCodeSchema = z.string().regex(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}$/);

/** `GET /certificates`, newest first, with the courses that can have one. */
export const certificateSchema = z.strictObject({
  id,
  code: certificateCodeSchema,
  /** As they were when it was issued. Neither changes later. */
  holderName: text,
  courseTitle: titleSchema,
  tutorName: text,
  completedOn: daySchema,
  issuedOn: daySchema,
  state: z.enum(["valid", "revoked"]),
});
export type Certificate = z.infer<typeof certificateSchema>;
export const certificatesResponseSchema = pageSchema(certificateSchema).extend({
  available: z.array(z.strictObject({ courseId: id, title: titleSchema })).max(100),
});
/** `POST /certificates`. Once for each course, when every lesson of the version the student sees is done. Else `ACTION_FORBIDDEN`. */
export const issueCertificateRequestSchema = z.strictObject({ courseId: id });

/** `GET /certificate-checks/{code}`, for anyone. An unknown code is `NOT_FOUND`. It never gives an email or an identifier. */
export const certificateCheckSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("valid"), holderName: text, courseTitle: titleSchema, completedOn: daySchema, issuedOn: daySchema }),
  z.strictObject({ state: z.literal("revoked"), revokedOn: daySchema }),
]);
export type CertificateCheck = z.infer<typeof certificateCheckSchema>;

export const achievementKinds = ["firstLesson", "firstTest", "firstTask", "tenMistakesResolved", "sevenActiveDays", "firstCourseDone"] as const;
/** `GET /achievements`. All of them, reached or not. Private, and never compared with other students. */
export const achievementsResponseSchema = z.strictObject({
  items: z.array(z.strictObject({ kind: z.enum(achievementKinds), reachedAt: z.iso.datetime().nullable(), done: z.int().nonnegative(), needed: z.int().positive() })),
});
export type Achievements = z.infer<typeof achievementsResponseSchema>;

/** `GET /managed-certificates` */
export const managedCertificatesQuerySchema = pageQuerySchema.extend({ q: lineSchema(100).min(2).optional(), state: certificateSchema.shape.state.optional() });
export const managedCertificateSchema = certificateSchema.extend({ version: versionSchema, learnerId: id, revokedReason: z.string().nullable(), canRevoke: z.boolean() });
export type ManagedCertificate = z.infer<typeof managedCertificateSchema>;
export const managedCertificatesResponseSchema = pageSchema(managedCertificateSchema);
/** `POST /managed-certificates/{id}/revoke`. Needs `requireProof`. It cannot be undone, but a new one can be issued. */
export const revokeCertificateRequestSchema = z.strictObject({ version: versionSchema, reason: lineSchema(500).min(1) });
