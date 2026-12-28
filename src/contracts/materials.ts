import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";

/**
 * Files, videos and documents, and how a lesson points to them.
 * The rules are in docs/contracts/s05-s07-learning.md. No reply here ever holds a storage address or a provider's key.
 */

const id = z.uuid();
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

/** Goes up with every change. An older one than the server's is a `CONFLICT`. */
export const versionSchema = z.int().positive();
/** The number of a finished version of a document, question, test or task. A finished version never changes. */
export const numberSchema = z.int().positive();
/** A name in both languages, for everything that a student can see in a list. */
export const titleSchema = z.strictObject({ en: lineSchema(200).min(1), "zh-HK": lineSchema(200).min(1) });
/** The language of a file, a caption or a question. */
export const contentLanguages = ["en", "zh-HK"] as const;

// ---- What this site can do now ----

/** `GET /learning-options`. The pages hide what is off. The server refuses it as well, with `FEATURE_UNAVAILABLE`. */
export const learningOptionsSchema = z.strictObject({
  /** Tutors and assistants answer questions, mark work and send reports. One setting, until the client decides. */
  staffHelp: z.boolean(),
  canUploadFiles: z.boolean(),
  canUploadVideos: z.boolean(),
});
export type LearningOptions = z.infer<typeof learningOptionsSchema>;

// ---- Files ----

const pdf = "application/pdf";
const pictures = ["image/jpeg", "image/png", "image/webp"] as const;
const megabyte = 1024 * 1024;

/** What each kind of file may be. The server looks at the content too, never only at the name or the type that is sent. */
export const filePurposes = {
  document: { types: [pdf], maximumBytes: 25 * megabyte },
  questionPicture: { types: pictures, maximumBytes: 5 * megabyte },
  taskFile: { types: [pdf, ...pictures], maximumBytes: 25 * megabyte },
  questionImport: { types: ["text/csv"], maximumBytes: 1 * megabyte },
  /** Only a student sends these two. */
  studentWork: { types: [pdf, ...pictures], maximumBytes: 10 * megabyte },
  doubtPicture: { types: pictures, maximumBytes: 5 * megabyte },
  /** For staff, from S13. The first becomes public when it is used. */
  sitePicture: { types: pictures, maximumBytes: 5 * megabyte },
  settlementStatement: { types: ["text/csv"], maximumBytes: 5 * megabyte },
  /** For Admin, from S14. It is deleted 30 days after its batch was opened or reversed. */
  shopifyOrders: { types: ["text/csv"], maximumBytes: 20 * megabyte },
} as const;
export type FilePurpose = keyof typeof filePurposes;
const purposeSchema = z.enum(Object.keys(filePurposes) as [FilePurpose, ...FilePurpose[]]);

export const fileStates = ["waiting", "checking", "ready", "refused"] as const;
export const refusedReasons = ["wrongType", "tooLarge", "unsafe", "unreadable"] as const;

/** `GET /files/{id}`. For whoever may read its content. Until it is ready, that is only the person who sent it. */
export const fileSchema = z
  .strictObject({
    id,
    purpose: purposeSchema,
    name: lineSchema(200).min(1),
    type: z.string().min(1),
    bytes: z.int().positive(),
    state: z.enum(fileStates),
    refusedBecause: z.enum(refusedReasons).nullable(),
  })
  .refine(({ state, refusedBecause }) => (state === "refused") === (refusedBecause !== null), { path: ["refusedBecause"] });
export type FileRecord = z.infer<typeof fileSchema>;

/** Where the browser sends the bytes. The page does what it says and never builds an address itself. */
export const uploadSchema = z.discriminatedUnion("kind", [
  /** One `PUT` of the whole file, with these headers. The address can be on this site or a signed one elsewhere. */
  z.strictObject({ kind: z.literal("put"), url: z.string().min(1), headers: z.record(z.string(), z.string()), expiresAt: moment }),
  /** A resumable upload by the tus protocol, straight to the video company. */
  z.strictObject({ kind: z.literal("tus"), endpoint: z.url({ protocol: /^https$/ }), headers: z.record(z.string(), z.string()), expiresAt: moment }),
]);
export type Upload = z.infer<typeof uploadSchema>;

/** `POST /files` */
export const newFileRequestSchema = z
  .strictObject({ purpose: purposeSchema, name: lineSchema(200).min(1), type: z.string().min(1).max(100), bytes: z.int().positive() })
  .refine(({ purpose, type }) => (filePurposes[purpose].types as readonly string[]).includes(type), { path: ["type"] })
  .refine(({ purpose, bytes }) => bytes <= filePurposes[purpose].maximumBytes, { path: ["bytes"] });
export const newFileResponseSchema = z.strictObject({ file: fileSchema, upload: uploadSchema });

// ---- Items that belong to one course ----

/** Shared by documents, tests and tasks: one draft, and finished versions that never change. */
export const courseItemShape = {
  id,
  courseId: id,
  version: versionSchema,
  title: titleSchema,
  /** The newest finished version. Null until the first is finished. */
  latest: numberSchema.nullable(),
  /** True when the draft differs from `latest`. */
  hasChanges: z.boolean(),
  archived: z.boolean(),
  updatedAt: moment,
};
export const courseItemsQuerySchema = pageQuerySchema.extend({ courseId: id, archived: z.stringbool().default(false) });
/** `finish` turns the draft into the next numbered version. Students see it once a course version that names it is approved. */
export const courseItemActionSchema = z.strictObject({ action: z.enum(["finish", "archive", "unarchive"]), version: versionSchema });

// ---- Documents ----

export const managedDocumentSchema = z.strictObject({
  ...courseItemShape,
  language: z.enum(contentLanguages),
  /** The file of the draft. */
  file: fileSchema.nullable(),
  /** The pages of the draft's file. Null exactly when there is no file. */
  pages: z.int().positive().nullable(),
  /** Newest first. */
  versions: z.array(z.strictObject({ number: numberSchema, fileId: id, pages: z.int().positive(), finishedAt: moment, change: lineSchema(300) })),
}).refine(({ file, pages }) => (file === null) === (pages === null), { path: ["pages"] });
export type ManagedDocument = z.infer<typeof managedDocumentSchema>;
export const managedDocumentsResponseSchema = pageSchema(managedDocumentSchema);
const documentContentShape = {
  title: titleSchema,
  language: z.enum(contentLanguages),
  fileId: id.nullable(),
  /** How many pages the file has, counted by the tutor's page. Null exactly when there is no file. */
  pages: z.int().positive().nullable(),
};
const hasPagesOfFile = ({ fileId, pages }: { fileId: string | null; pages: number | null }) => (fileId === null) === (pages === null);
/** `POST /managed-documents` */
export const createDocumentRequestSchema = z.strictObject({ courseId: id, ...documentContentShape }).refine(hasPagesOfFile, { path: ["pages"] });
/** `PUT /managed-documents/{id}`. `change` tells students what is new. */
export const saveDocumentRequestSchema = z
  .strictObject({ version: versionSchema, ...documentContentShape, change: lineSchema(300) })
  .refine(hasPagesOfFile, { path: ["pages"] });

// ---- Videos ----

/** `waiting` has no whole file yet. A video is never replaced in place: a new one is made, and the course names it. */
export const videoStates = ["waiting", "processing", "ready", "failed"] as const;
export const chapterSchema = z.strictObject({ atSeconds: z.int().nonnegative(), title: titleSchema });
const chaptersSchema = z
  .array(chapterSchema)
  .max(100)
  .refine((chapters) => chapters.every(({ atSeconds }, i) => i === 0 || atSeconds > chapters[i - 1]!.atSeconds));

export const managedVideoSchema = z.strictObject({
  id,
  courseId: id,
  version: versionSchema,
  title: titleSchema,
  state: z.enum(videoStates),
  /** Null until it is ready. */
  durationSeconds: z.int().positive().nullable(),
  chapters: chaptersSchema,
  captions: z.array(z.enum(contentLanguages)).refine(noRepeats),
  archived: z.boolean(),
  updatedAt: moment,
});
export type ManagedVideo = z.infer<typeof managedVideoSchema>;
export const managedVideosResponseSchema = pageSchema(managedVideoSchema);
/** `POST /videos` */
export const createVideoRequestSchema = z.strictObject({
  courseId: id,
  title: titleSchema,
  fileName: lineSchema(200).min(1),
  type: z.enum(["video/mp4", "video/quicktime", "video/webm"]),
  bytes: z.int().positive().max(10 * 1024 * megabyte),
});
/** Also the reply to `POST /videos/{id}/upload`, which starts a failed or broken upload again. */
export const videoUploadResponseSchema = z.strictObject({ video: managedVideoSchema, upload: uploadSchema });
/** `PUT /videos/{id}` */
export const saveVideoRequestSchema = z.strictObject({ version: versionSchema, title: titleSchema, chapters: chaptersSchema });
/** `POST /videos/{id}/actions` */
export const videoActionRequestSchema = z.strictObject({ action: z.enum(["archive", "unarchive"]), version: versionSchema });
/** `PUT /videos/{id}/captions/{language}`. A WebVTT file as text. The server reads it, and refuses one with times that go backwards. */
export const captionsRequestSchema = z.strictObject({ vtt: z.string().min(1).max(500_000) });

/** The captions as text, beside the video. */
export const transcriptSchema = z.strictObject({
  language: z.enum(contentLanguages),
  cues: z.array(z.strictObject({ from: z.number().nonnegative(), to: z.number().nonnegative(), text: z.string().min(1) })),
});

/** How the page shows a video. The address works for a short time and must never be stored or logged. */
export const playerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("bunny"), embedUrl: z.url({ protocol: /^https$/, hostname: /(^|\.)mediadelivery\.net$/ }) }),
  /** The made-up video service. Never in production. */
  z.strictObject({ kind: z.literal("simulated"), src: z.string().regex(/^\/api\/v1\//) }),
]);
export type Player = z.infer<typeof playerSchema>;
/** `POST /videos/{id}/preview`, for its owner and for whoever is approving the course. */
export const videoPreviewSchema = z.strictObject({
  player: playerSchema,
  asksAgainAt: moment,
  /** The current captions for the owner, and the copy kept with the course version for the approver. */
  transcripts: z.array(transcriptSchema).max(2),
});
export type VideoPreview = z.infer<typeof videoPreviewSchema>;

// ---- What a lesson holds ----

/** Part of a course version, so a change of anything a student learns from goes through approval. */
export const materialSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("video"), id }),
  z.strictObject({ kind: z.literal("document"), id, number: numberSchema, canDownload: z.boolean() }),
  z.strictObject({ kind: z.literal("test"), id, number: numberSchema }),
  z.strictObject({ kind: z.literal("task"), id, number: numberSchema }),
]);
export type Material = z.infer<typeof materialSchema>;
export const materialsSchema = z
  .array(materialSchema)
  .max(20)
  .refine((materials) => noRepeats(materials.map((material) => material.id)))
  .refine((materials) => materials.filter(({ kind }) => kind === "video").length <= 1);

/** `GET /managed-courses/{id}/materials`. Everything that belongs to the course and can be put in a lesson. */
export const availableMaterialsSchema = z.strictObject({
  items: z.array(
    z.strictObject({ kind: z.enum(["video", "document", "test", "task"]), id, title: titleSchema, latest: numberSchema.nullable(), isReady: z.boolean() }),
  ),
});
export type AvailableMaterials = z.infer<typeof availableMaterialsSchema>;
