import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema, localeQuerySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { contentLanguages, fileSchema, numberSchema, playerSchema, titleSchema, transcriptSchema, versionSchema } from "./materials";

/** Lessons, progress, reading, notes and questions to a tutor. The rules are in docs/contracts/s05-s07-learning.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
/** A day in Hong Kong. */
export const daySchema = z.iso.date();
const seconds = z.int().nonnegative();
const percent = z.int().min(0).max(100);
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

// ---- A course that the student owns ----

export const lessonStates = ["notStarted", "started", "done"] as const;
const lessonNameSchema = z.strictObject({ id, title: text });

/** `GET /my-courses/{courseId}?locale=`. The outline shows while access is upcoming or active. `NOT_FOUND` after it ends. */
export const studentCourseSchema = z.strictObject({
  courseId: id,
  title: text,
  /** The course version that the student sees now. */
  number: numberSchema,
  state: z.enum(["upcoming", "active"]),
  startsAt: moment,
  endsAt: moment,
  progress: z.strictObject({ lessonsDone: z.int().nonnegative(), lessons: z.int().nonnegative(), watchedPercent: percent }),
  /** Where "Continue" goes. Null when every lesson is done, or none can be opened. */
  continueWith: lessonNameSchema.nullable(),
  modules: z.array(
    z.strictObject({
      id,
      title: text,
      lessons: z.array(
        z.strictObject({
          ...lessonNameSchema.shape,
          minutes: z.int().positive().nullable(),
          state: z.enum(lessonStates),
          holds: z.array(z.enum(["video", "document", "test", "task"])).refine(noRepeats),
        }),
      ),
    }),
  ),
});
export type StudentCourse = z.infer<typeof studentCourseSchema>;

/** `GET /my-courses/{courseId}/lessons/{lessonId}?locale=`. It holds no address of a video or a file. */
export const studentLessonSchema = z.strictObject({
  courseId: id,
  courseTitle: text,
  number: numberSchema,
  moduleTitle: text,
  id,
  title: text,
  state: z.enum(lessonStates),
  video: z
    .strictObject({
      id,
      title: text,
      durationSeconds: z.int().positive(),
      chapters: z.array(z.strictObject({ atSeconds: seconds, title: text })),
      captions: z.array(z.enum(contentLanguages)),
      resumeAt: seconds,
      watchedPercent: percent,
    })
    .nullable(),
  documents: z.array(z.strictObject({ id, number: numberSchema, title: text, pages: z.int().positive(), language: z.enum(contentLanguages) })),
  tests: z.array(z.strictObject({ id, title: text, minutes: z.int().positive().nullable(), lastAttemptId: id.nullable() })),
  tasks: z.array(z.strictObject({ id, title: text, kind: z.enum(["assignment", "essay"]), dueAt: moment.nullable(), isSubmitted: z.boolean() })),
  previous: lessonNameSchema.nullable(),
  next: lessonNameSchema.nullable(),
});
export type StudentLesson = z.infer<typeof studentLessonSchema>;

/** `PUT /my-courses/{courseId}/lessons/{lessonId}/done` */
export const lessonDoneRequestSchema = z.strictObject({ isDone: z.boolean() });

// ---- Playing a video ----

/**
 * `POST /my-courses/{courseId}/lessons/{lessonId}/playback`, when the student presses play. `replaces` is the playback
 * that this one goes on from, such as when its address ends. The old one then stops counting.
 */
export const startPlaybackRequestSchema = z.strictObject({ replaces: id.nullable() });
/** The reply. Access is checked here, each time. */
export const playbackSchema = z.strictObject({
  playbackId: id,
  player: playerSchema,
  /** The page asks for a new playback before this. */
  asksAgainAt: moment,
  resumeAt: seconds,
  transcripts: z.array(transcriptSchema).max(2),
});
export type Playback = z.infer<typeof playbackSchema>;

/** `PUT /playbacks/{id}/progress`, about every 15 seconds while playing, and on pause and leaving. */
export const progressRequestSchema = z.strictObject({
  /** Goes up by at least one with each report of this playback. A lower or equal one changes nothing. */
  sequence: z.int().positive(),
  positionSeconds: seconds,
  /** Parts played since the last report. Skipped parts are left out. */
  watched: z.array(z.tuple([seconds, seconds]).refine(([from, to]) => to > from)).max(50),
});
export const progressResponseSchema = z.strictObject({ watchedPercent: percent, state: z.enum(lessonStates) });

// ---- Reading ----

/** `GET /documents?locale=`. Every document in the student's active courses. */
export const documentsQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, courseId: id.optional() });
export const studentDocumentSummarySchema = z.strictObject({
  id,
  courseId: id,
  courseTitle: text,
  title: text,
  number: numberSchema,
  pages: z.int().positive(),
  language: z.enum(contentLanguages),
  /** What changed, when this version is newer than the one the student last opened. */
  update: z.strictObject({ change: text.nullable() }).nullable(),
});
export type StudentDocumentSummary = z.infer<typeof studentDocumentSummarySchema>;
export const documentsResponseSchema = pageSchema(studentDocumentSummarySchema);

/** `GET /documents/{id}?locale=&number=`. An older number works only for a student who opened it before. */
export const documentQuerySchema = localeQuerySchema.extend({ number: z.coerce.number().int().positive().optional() });
export const studentDocumentSchema = studentDocumentSummarySchema.extend({
  /** Read it from `GET /files/{fileId}/content`. */
  fileId: id,
  canDownload: z.boolean(),
  lastPage: z.int().positive(),
  latest: numberSchema,
  lessons: z.array(lessonNameSchema),
});
export type StudentDocument = z.infer<typeof studentDocumentSchema>;
/** `PUT /documents/{id}/place` */
export const documentPlaceRequestSchema = z.strictObject({ number: numberSchema, page: z.int().positive() });

// ---- Notes, highlights and bookmarks ----

/** Parts of the page's width and height, from the top left, so that zoom does not matter. */
const share = z.number().min(0).max(1);
const areaSchema = z.strictObject({ x: share, y: share, width: share, height: share });

/** Where a note belongs. It stays with that version of a document. */
export const notePlaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id, videoId: id.nullable(), atSeconds: seconds.nullable() }),
  z.strictObject({
    kind: z.literal("document"),
    documentId: id,
    number: numberSchema,
    page: z.int().positive(),
    /** Empty for a note about the whole page. */
    areas: z.array(areaSchema).max(100),
    quote: messageSchema(2000).nullable(),
  }),
  z.strictObject({ kind: z.literal("none") }),
]);
export type NotePlace = z.infer<typeof notePlaceSchema>;

export const noteKinds = ["note", "highlight", "bookmark"] as const;
export const noteColours = ["yellow", "green", "blue", "pink"] as const;

const noteShape = {
  kind: z.enum(noteKinds),
  text: messageSchema(10_000).nullable(),
  colour: z.enum(noteColours),
  folderId: id.nullable(),
};
export const noteSchema = z.strictObject({
  id,
  version: versionSchema,
  ...noteShape,
  /** After the access ends, `quote` is null and the place cannot be opened. The student's own words stay. */
  place: notePlaceSchema,
  /** The lesson or document, in the page's language. Null for `none`. */
  placeTitle: text.nullable(),
  canOpenPlace: z.boolean(),
  createdAt: moment,
  updatedAt: moment,
});
export type Note = z.infer<typeof noteSchema>;

const hasWords = ({ kind, text: words }: { kind: (typeof noteKinds)[number]; text: string | null }) => kind !== "note" || words !== null;
/** `POST /notes?locale=`. The page makes the identifier, so a repeated request makes one note. */
export const createNoteRequestSchema = z.strictObject({ id, ...noteShape, place: notePlaceSchema }).refine(hasWords, { path: ["text"] });
/** `PUT /notes/{id}?locale=` */
export const saveNoteRequestSchema = z.strictObject({ version: versionSchema, ...noteShape }).refine(hasWords, { path: ["text"] });

/** `GET /notes?locale=`, last changed first. With `documentId` or `lessonId`, in the order of the page or the time. */
export const notesQuerySchema = pageQuerySchema.extend({
  ...localeQuerySchema.shape,
  kind: z.enum(noteKinds).optional(),
  folderId: id.optional(),
  courseId: id.optional(),
  lessonId: id.optional(),
  documentId: id.optional(),
  number: z.coerce.number().int().positive().optional(),
  q: lineSchema(100).min(1).optional(),
});
export const notesResponseSchema = pageSchema(noteSchema);

export const folderSchema = z.strictObject({ id, name: lineSchema(100).min(1), notes: z.int().nonnegative() });
/** `GET /note-folders`. 100 at most, by name. */
export const foldersResponseSchema = z.strictObject({ items: z.array(folderSchema).max(100) });
/** `PUT /note-folders/{id}`, which makes it or renames it. Deleting a folder keeps its notes. */
export const saveFolderRequestSchema = z.strictObject({ name: lineSchema(100).min(1) });

// ---- The student's first page ----

/** `GET /student-home?locale=`. Every number comes from real records. A part with nothing in it is empty, never made up. */
export const studentHomeSchema = z.strictObject({
  firstName: text,
  continueWith: z
    .array(z.strictObject({ courseId: id, courseTitle: text, lesson: lessonNameSchema, resumeAt: seconds, lessonsDone: z.int(), lessons: z.int() }))
    .max(3),
  dueTasks: z.array(z.strictObject({ taskId: id, title: text, dueAt: moment })).max(5),
  openAttempts: z.array(z.strictObject({ attemptId: id, title: text, endsAt: moment.nullable() })).max(3),
  recentResults: z.array(z.strictObject({ attemptId: id, title: text, marks: z.number(), outOf: z.number() })).max(3),
  revisionTasks: z.array(z.strictObject({ id, title: text, dueOn: daySchema.nullable() })).max(5),
  cardsDue: z.int().nonnegative(),
  mistakesOpen: z.int().nonnegative(),
  unread: z.int().nonnegative(),
});
export type StudentHome = z.infer<typeof studentHomeSchema>;

// ---- For the refund decision ----

/** `GET /managed-refunds/{id}/usage`. What was used since the purchase. The page must say that a student can leave out watching time. */
export const refundUsageSchema = z.strictObject({
  /** For places of a group, how many people took one, and the figures are for all of them together. Null for every other order. */
  placesTaken: z.int().nonnegative().nullable(),
  /** How many of those people have deleted their account. Their places still count, but what they used is gone. Null for every other order. */
  deletedAccounts: z.int().nonnegative().nullable(),
  courses: z.array(
    z.strictObject({
      courseId: id,
      title: titleSchema,
      /** Of all video in the course as the student sees it now, for a group of that for each place taken. Null when it has none. */
      watchedPercent: percent.nullable(),
      lessonsOpened: z.int().nonnegative(),
      lessons: z.int().nonnegative(),
      documentsOpened: z.int().nonnegative(),
      testsStarted: z.int().nonnegative(),
      worksSubmitted: z.int().nonnegative(),
      lastUsedAt: moment.nullable(),
    }),
  ),
});
export type RefundUsage = z.infer<typeof refundUsageSchema>;

// ---- Staff help, last slices: who helps with a course ----

/** `GET` and `PUT /managed-courses/{id}/team`. The owner chooses. A name is all that is shown. */
export const teamMemberSchema = z.strictObject({ personId: id, name: text });
export const courseTeamSchema = z.strictObject({ version: versionSchema, owner: teamMemberSchema, assistants: z.array(teamMemberSchema).max(20) });
export type CourseTeam = z.infer<typeof courseTeamSchema>;
export const saveTeamRequestSchema = z.strictObject({ version: versionSchema, assistantIds: z.array(id).max(20).refine(noRepeats) });
/** `GET /teaching-assistants` */
export const teachingAssistantsResponseSchema = pageSchema(teamMemberSchema);

// ---- Staff help: questions to a tutor ----

/** `open` waits for staff and `answered` waits for the student, as for tickets. */
export const doubtStates = ["open", "answered", "closed"] as const;
export const doubtPlaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lesson"), lessonId: id, videoId: id.nullable(), atSeconds: seconds.nullable() }),
  z.strictObject({ kind: z.literal("document"), documentId: id, number: numberSchema, page: z.int().positive() }),
  /** Only after the result is out, so that nobody asks during a test. */
  z.strictObject({ kind: z.literal("attempt"), attemptId: id, partId: id }),
]);
export type DoubtPlace = z.infer<typeof doubtPlaceSchema>;

const doubtShape = {
  id,
  subject: lineSchema(150).min(1),
  state: z.enum(doubtStates),
  courseId: id,
  courseTitle: text,
  createdAt: moment,
  updatedAt: moment,
};
export const doubtSummarySchema = z.strictObject(doubtShape);
export type DoubtSummary = z.infer<typeof doubtSummarySchema>;
/** `GET /doubts?locale=` */
export const doubtsQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
export const doubtsResponseSchema = pageSchema(doubtSummarySchema);

const doubtBody = {
  place: doubtPlaceSchema,
  /** The course version that the student saw when asking. */
  number: numberSchema,
  placeTitle: text,
  /** False when that lesson or document is no longer in the course. */
  canOpenPlace: z.boolean(),
};
const pictureIds = z.array(id).max(3).refine(noRepeats);
const pictures = z.array(fileSchema).max(3);
const wordsSchema = messageSchema(4000);

/** `GET /doubts/{id}?locale=`, and the reply to every request about it. */
export const doubtSchema = z.strictObject({
  ...doubtShape,
  ...doubtBody,
  messages: z.array(z.strictObject({ id, at: moment, from: z.enum(["student", "staff"]), byName: text.nullable(), text, pictures })).min(1),
});
export type Doubt = z.infer<typeof doubtSchema>;
/** `POST /doubts?locale=` */
export const askDoubtRequestSchema = z.strictObject({ courseId: id, place: doubtPlaceSchema, subject: lineSchema(150).min(1), message: wordsSchema, pictureIds });
/** `POST /doubts/{id}/messages?locale=`. Writing in a closed one opens it again. */
export const doubtMessageRequestSchema = z.strictObject({ message: wordsSchema, pictureIds });

/** `GET /managed-doubts?locale=`. Only of courses that this person teaches or helps with. The longest wait comes first. */
export const managedDoubtsQuerySchema = doubtsQuerySchema.extend({
  state: z.enum(doubtStates).optional(),
  courseId: id.optional(),
  /** Those passed on to the tutor. */
  escalated: z.stringbool().optional(),
});
export const managedDoubtSummarySchema = z.strictObject({ ...doubtShape, studentName: text, isEscalated: z.boolean() });
export type ManagedDoubtSummary = z.infer<typeof managedDoubtSummarySchema>;
export const managedDoubtsResponseSchema = pageSchema(managedDoubtSummarySchema);
export const doubtActions = ["escalate", "close", "reopen"] as const;
export const managedDoubtSchema = z.strictObject({
  ...managedDoubtSummarySchema.shape,
  ...doubtBody,
  version: versionSchema,
  messages: z.array(z.strictObject({ id, at: moment, from: z.enum(["student", "staff", "note"]), byName: text, text, pictures })).min(1),
  canReply: z.boolean(),
  actions: z.array(z.enum(doubtActions)),
});
export type ManagedDoubt = z.infer<typeof managedDoubtSchema>;
/** `POST /managed-doubts/{id}/messages`. A `note` is never shown to the student. */
export const staffDoubtMessageRequestSchema = z.strictObject({ kind: z.enum(["reply", "note"]), message: wordsSchema });
/** `POST /managed-doubts/{id}/actions` */
export const doubtActionRequestSchema = z.strictObject({ action: z.enum(doubtActions), version: versionSchema });
