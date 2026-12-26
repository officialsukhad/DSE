import { z } from "zod";
import { pageQuerySchema, pageSchema } from "../../contracts/api";
import * as assessment from "../../contracts/assessment";
import { localeQuerySchema } from "../../contracts/catalogue";
import { paragraphSchema, taskKinds } from "../../contracts/marking";
import * as materials from "../../contracts/materials";
import { transcriptSchema } from "../../contracts/learning";

/**
 * Provisional. The changes to the S05 to S07 formats that both developers agreed on 27 December 2026, on top of the
 * shared files at f5ea09c. Sukhad's commit puts them into `src/contracts/`. Then point the imports there and delete this
 * file. The names and addresses of the totals and of the student's own texts are guesses until that commit is here.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();

// Point 1: the captions, for the tutor and for whoever approves.
export const videoPreviewSchema = materials.videoPreviewSchema.extend({ transcripts: z.array(transcriptSchema).max(2) });
export type VideoPreview = z.infer<typeof videoPreviewSchema>;

// Point 9: sent when the student presses play. `replaces` is the playback that this page had before.
export const playbackRequestSchema = z.strictObject({ replaces: id.nullable() });

// Point 10: a sum of marks can be above the 1,000 that one part can have.
export const totalMarksSchema = z.number().min(0).multipleOf(0.5);
export const resultSchema = z.strictObject({
  ...assessment.resultSchema.shape,
  marks: totalMarksSchema,
  outOf: totalMarksSchema,
  selfMarks: totalMarksSchema,
  selfOutOf: totalMarksSchema,
  correction: z.strictObject({ at: moment, marksBefore: totalMarksSchema }).nullable(),
  topics: z.array(z.strictObject({ topic: text, marks: totalMarksSchema, outOf: totalMarksSchema })),
});
export type Result = z.infer<typeof resultSchema>;

// Point 7: false when the questions cannot be opened now. The marks stay in the list.
export const attemptSummarySchema = z.strictObject({
  ...assessment.attemptSummarySchema.shape,
  marks: totalMarksSchema.nullable(),
  outOf: totalMarksSchema,
  canOpen: z.boolean(),
});
export type AttemptSummary = z.infer<typeof attemptSummarySchema>;
export const attemptsResponseSchema = pageSchema(attemptSummarySchema);

// Point 12: the page counts the pages of a PDF. Null exactly when there is no file.
const pages = z.int().positive().nullable();
const hasPages = (sent: { fileId: string | null; pages: number | null }) => (sent.fileId === null) === (sent.pages === null);
export const createDocumentRequestSchema = z
  .strictObject({ ...materials.createDocumentRequestSchema.shape, pages })
  .refine(hasPages, { path: ["pages"] });
export const saveDocumentRequestSchema = z
  .strictObject({ ...materials.saveDocumentRequestSchema.shape, pages })
  .refine(hasPages, { path: ["pages"] });

/** Point 14: the most versions of one piece of work. */
export const maximumWorkVersions = 20;

// Essay text after the access ends: the student's own words, and never the prompt, the marking scheme or a file.
const ownText = { taskId: id, title: text, kind: z.enum(taskKinds), updatedAt: moment };
/** `GET /own-texts?locale=`, last changed first. */
export const ownTextsPath = "/own-texts";
export const ownTextsQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
export const ownTextSummarySchema = z.strictObject({ ...ownText, versions: z.int().nonnegative() });
export type OwnTextSummary = z.infer<typeof ownTextSummarySchema>;
export const ownTextsResponseSchema = pageSchema(ownTextSummarySchema);
/** `GET /own-texts/{taskId}?locale=` */
export const ownTextSchema = z.strictObject({
  ...ownText,
  /** Newest first. */
  versions: z.array(z.strictObject({ number: materials.numberSchema, submittedAt: moment, paragraphs: z.array(paragraphSchema) })),
  draft: z.strictObject({ plan: z.string(), paragraphs: z.array(paragraphSchema), savedAt: moment.nullable() }),
});
export type OwnText = z.infer<typeof ownTextSchema>;
