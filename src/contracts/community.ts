import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema, subjectKeySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { titleSchema, versionSchema } from "./materials";

/** Discussions between signed-in students, and looking after them. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

/** The name others see. Never the person's own name, and unique without regard to capitals. */
export const pseudonymSchema = lineSchema(30).min(3);
/** Plain text. The page makes https addresses into links and shows nothing else as code or HTML. */
const bodySchema = messageSchema(5000);
const threadTitleSchema = lineSchema(150).min(5);
const tagsSchema = z.array(lineSchema(30).min(2)).max(5).refine(noRepeats);

// ---- Who the person is here ----

/** `GET /community/profile` */
export const communityProfileSchema = z.strictObject({
  /** Null until they choose one, which they do before their first post. */
  pseudonym: pseudonymSchema.nullable(),
  /** When it can be changed again. Null for now. */
  canRenameFrom: moment.nullable(),
  /** The community guidelines, which are the published page `community`. Zero while nothing is published, and then nobody can post. */
  guidelinesVersion: count,
  acceptedVersion: count,
  state: z.enum(["active", "limited", "suspended"]),
  /** When a limit or a suspension ends. */
  until: moment.nullable(),
});
export type CommunityProfile = z.infer<typeof communityProfileSchema>;
/** `PUT /community/profile`. A name someone else has is `ALREADY_USED`. */
export const saveProfileRequestSchema = z.strictObject({ pseudonym: pseudonymSchema, acceptedVersion: z.int().positive() });

// ---- Boards ----

/** `global` is the one feed for everyone. The others are apart from it, and never appear in it. */
export const boardKinds = ["global", "subject", "group", "course"] as const;
/** `GET /community/boards`. Only the boards this person may read. */
export const boardSchema = z.strictObject({
  id,
  kind: z.enum(boardKinds),
  title: titleSchema,
  description: titleSchema.nullable(),
  subject: subjectKeySchema.nullable(),
  courseId: id.nullable(),
  isMember: z.boolean(),
  canPost: z.boolean(),
  /** Seconds between two posts by one person. Zero is no slow mode. */
  slowModeSeconds: count,
});
export type Board = z.infer<typeof boardSchema>;
export const boardsResponseSchema = z.strictObject({ items: z.array(boardSchema).max(300) });
/** `PUT /community/boards/{id}/membership`. For groups. A course board follows the access to the course. */
export const membershipRequestSchema = z.strictObject({ isMember: z.boolean() });

// ---- Threads and replies ----

const authorSchema = z.strictObject({
  /** Changes for each person who asks, so two readers cannot compare them. It works in block requests. */
  id: text,
  name: text,
  /** `tutor` only for the course's own team. `staff` is a moderator. Neither shows a real name unless they chose it. */
  role: z.enum(["student", "tutor", "staff"]),
  isMe: z.boolean(),
});
/** `held` waits for a moderator, and `hidden` and `removed` are decisions. Others see none of them. */
export const postStates = ["visible", "held", "hidden", "removed", "deleted"] as const;
const mineSchema = z.strictObject({ isSaved: z.boolean(), isFollowed: z.boolean(), isMuted: z.boolean() });

export const threadSummarySchema = z.strictObject({
  id,
  boardId: id,
  title: threadTitleSchema,
  excerpt: z.string().max(300),
  tags: tagsSchema,
  author: authorSchema,
  createdAt: moment,
  lastPostAt: moment,
  replies: count,
  helpful: count,
  isPinned: z.boolean(),
  isLocked: z.boolean(),
  isAnswered: z.boolean(),
  /** Anything but `visible` is only ever sent to its author. */
  state: z.enum(postStates),
  mine: mineSchema,
});
export type ThreadSummary = z.infer<typeof threadSummarySchema>;
/** `GET /community/threads`. Pinned ones come first with `newest` and `active`. */
export const threadsQuerySchema = pageQuerySchema.extend({
  boardId: id.optional(),
  sort: z.enum(["newest", "active", "helpful"]).default("newest"),
  tag: lineSchema(30).min(2).optional(),
  q: lineSchema(100).min(2).optional(),
  only: z.enum(["saved", "followed", "mine", "unanswered"]).optional(),
});
export const threadsResponseSchema = pageSchema(threadSummarySchema);

export const postActions = ["edit", "delete", "report", "react", "reply", "accept"] as const;
export const postSchema = z.strictObject({
  id,
  threadId: id,
  /** The reply it answers. Null for the first post and for a reply to the thread. Always in the same thread. */
  parentId: id.nullable(),
  /** Null when others may not read it any more. The gap stays, so that the replies to it still make sense. */
  body: bodySchema.nullable(),
  author: authorSchema.nullable(),
  createdAt: moment,
  editedAt: moment.nullable(),
  revision: z.int().positive(),
  state: z.enum(postStates),
  helpful: count,
  isHelpfulToMe: z.boolean(),
  isAnswer: z.boolean(),
  actions: z.array(z.enum(postActions)),
});
export type Post = z.infer<typeof postSchema>;
/** `GET /community/threads/{id}`. `first` is what the thread began with. */
export const threadSchema = threadSummarySchema.omit({ excerpt: true }).extend({ version: versionSchema, board: boardSchema, first: postSchema });
export type Thread = z.infer<typeof threadSchema>;
/** `GET /community/threads/{id}/replies`. Oldest first, and each reply after its parent. */
export const repliesResponseSchema = pageSchema(postSchema);

/** `POST /community/threads`. The page makes the identifiers. */
export const createThreadRequestSchema = z.strictObject({ id, boardId: id, title: threadTitleSchema, body: bodySchema, tags: tagsSchema });
/** `POST /community/threads/{id}/replies` */
export const createReplyRequestSchema = z.strictObject({ id, parentId: id.nullable(), body: bodySchema });
/** `PUT /community/posts/{id}`, and `DELETE /community/posts/{id}?revision=`. Title and tags only for the first post, and null for every other. */
export const editPostRequestSchema = z.strictObject({ revision: z.int().positive(), body: bodySchema, title: threadTitleSchema.nullable(), tags: tagsSchema.nullable() });
/** `GET /community/posts/{id}/history`, newest first. For the author and moderators. Others only see `editedAt`. The first post of a thread also has the title of that time. */
export const postHistoryResponseSchema = pageSchema(z.strictObject({ revision: z.int().positive(), at: moment, body: bodySchema, title: threadTitleSchema.optional() }));
/** `PUT /community/posts/{id}/helpful`. Never on one's own. */
export const helpfulRequestSchema = z.strictObject({ isHelpful: z.boolean() });
/** `PUT /community/threads/{id}/mine` */
export const threadMineRequestSchema = mineSchema;
/** `PUT /community/threads/{id}/answer`. By whoever asked, or the course's team. Null takes it back. */
export const acceptAnswerRequestSchema = z.strictObject({ postId: id.nullable() });

/** `PUT /community/blocks/{authorId}` and `GET /community/blocks`. A blocked person is not told. */
export const blockRequestSchema = z.strictObject({ isBlocked: z.boolean() });
export const blocksResponseSchema = pageSchema(z.strictObject({ authorId: text, name: text, blockedAt: moment }));

export const reportReasons = ["bullying", "personalDetails", "cheating", "spam", "unsafe", "offTopic", "other"] as const;
/** `POST /community/posts/{id}/reports`. One for each person and post. Who reported is never shown to the author. */
export const reportPostRequestSchema = z.strictObject({ reason: z.enum(reportReasons), note: messageSchema(1000).nullable() });

// ---- Decisions, as the author sees them ----

export const decisionKinds = ["hide", "remove", "limit", "suspend"] as const;
/** `GET /community/decisions`. Only about the person's own posts. */
export const decisionSchema = z.strictObject({
  id,
  kind: z.enum(decisionKinds),
  reason: z.enum(reportReasons),
  at: moment,
  until: moment.nullable(),
  /** The person's own words, which others no longer see. */
  body: z.string().nullable(),
  appeal: z.enum(["none", "waiting", "upheld", "overturned"]),
  canAppealUntil: moment.nullable(),
});
export type Decision = z.infer<typeof decisionSchema>;
export const decisionsResponseSchema = pageSchema(decisionSchema);
/** `POST /community/decisions/{id}/appeal`. Once. Another moderator decides it. */
export const appealRequestSchema = z.strictObject({ message: messageSchema(2000) });

// ---- Moderators ----

export const caseKinds = ["report", "held", "appeal"] as const;
export const moderationActions = ["dismiss", "approve", "hide", "restore", "remove", "lock", "unlock", "pin", "unpin", "limit", "suspend", "uphold", "overturn"] as const;
export type ModerationAction = (typeof moderationActions)[number];
/** `GET /moderation-cases`. The one that has waited longest comes first, and `unsafe` before all others. */
export const casesQuerySchema = pageQuerySchema.extend({ state: z.enum(["open", "closed"]).default("open"), kind: z.enum(caseKinds).optional(), boardId: id.optional() });
export const moderationCaseSummarySchema = z.strictObject({
  id,
  kind: z.enum(caseKinds),
  state: z.enum(["open", "closed"]),
  createdAt: moment,
  boardTitle: titleSchema,
  threadTitle: text,
  excerpt: z.string().max(300),
  reasons: z.array(z.enum(reportReasons)).refine(noRepeats),
  reports: count,
});
export type ModerationCaseSummary = z.infer<typeof moderationCaseSummarySchema>;
export const moderationCasesResponseSchema = pageSchema(moderationCaseSummarySchema);
/** `GET /moderation-cases/{id}`. It gives the name others see, and never the person's own name or email. */
export const moderationCaseSchema = moderationCaseSummarySchema.extend({
  version: versionSchema,
  post: z.strictObject({ id, threadId: id, body: z.string(), at: moment, state: z.enum(postStates), before: z.array(z.strictObject({ body: z.string(), authorName: text })).max(3) }),
  author: z.strictObject({ name: text, state: communityProfileSchema.shape.state, earlierDecisions: count }),
  notes: z.array(z.strictObject({ at: moment, reason: z.enum(reportReasons), note: z.string().nullable() })).max(50),
  appeal: z.string().nullable(),
  history: z.array(z.strictObject({ at: moment, byName: text, action: z.enum(moderationActions), reason: z.enum(reportReasons).nullable(), note: z.string() })).max(100),
  actions: z.array(z.enum(moderationActions)),
});
export type ModerationCase = z.infer<typeof moderationCaseSchema>;
/** `POST /moderation-cases/{id}/actions`. `reason` tells the author, and `note` is only for staff. `days` only for `limit` and `suspend`. */
export const moderationActionRequestSchema = z
  .strictObject({ action: z.enum(moderationActions), version: versionSchema, reason: z.enum(reportReasons).nullable(), note: messageSchema(1000), days: z.int().min(1).max(365).nullable() })
  .refine(({ action, days }) => (action === "limit" || action === "suspend") === (days !== null), { path: ["days"] })
  .refine(({ action, reason }) => !(decisionKinds as readonly string[]).includes(action) || reason !== null, { path: ["reason"] });

/**
 * `POST /moderation-cases/{id}/author`. Whose account it is, for when someone is in danger or the police ask. Needs
 * `learner.view` in the Super admin workspace and `requireProof`. Each look is recorded with its reason.
 */
export const revealAuthorRequestSchema = z.strictObject({ reason: lineSchema(500).min(1) });
export const revealAuthorResponseSchema = z.strictObject({ learnerId: id, name: text.nullable() });

/** `GET` and `POST /managed-boards`, `PUT /managed-boards/{id}`. The global board and course boards cannot be made or removed here. */
export const managedBoardSchema = z.strictObject({
  id,
  version: versionSchema,
  kind: z.enum(boardKinds),
  title: titleSchema,
  description: titleSchema.nullable(),
  subject: subjectKeySchema.nullable(),
  slowModeSeconds: z.int().min(0).max(3600),
  /** New posts wait for a moderator. */
  isHeldFirst: z.boolean(),
  isOpen: z.boolean(),
  members: count,
});
export type ManagedBoard = z.infer<typeof managedBoardSchema>;
export const managedBoardsResponseSchema = pageSchema(managedBoardSchema);
export const createBoardRequestSchema = managedBoardSchema.omit({ id: true, version: true, members: true, isOpen: true }).extend({ kind: z.enum(["subject", "group"]) });
export const saveBoardRequestSchema = managedBoardSchema.omit({ id: true, members: true, kind: true, subject: true });
