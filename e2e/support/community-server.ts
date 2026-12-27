import type { BrowserContext } from "@playwright/test";
import { pageQuerySchema } from "../../src/contracts/api";
import {
  acceptAnswerRequestSchema,
  appealRequestSchema,
  blockRequestSchema,
  blocksResponseSchema,
  boardsResponseSchema,
  communityProfileSchema,
  createReplyRequestSchema,
  createThreadRequestSchema,
  decisionsResponseSchema,
  editPostRequestSchema,
  helpfulRequestSchema,
  membershipRequestSchema,
  postHistoryResponseSchema,
  postSchema,
  repliesResponseSchema,
  reportPostRequestSchema,
  saveProfileRequestSchema,
  threadMineRequestSchema,
  threadSchema,
  threadsQuerySchema,
  threadsResponseSchema,
  type Board,
  type CommunityProfile,
  type Decision,
  type Post,
  type Thread,
} from "../../src/contracts/community";
import { exampleBoard, examplePost, exampleProfile, exampleRemovedReply, exampleThread, operationsIds } from "../../tests/support/operations-examples";
import { CertificatesServer } from "./certificates-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const me = { id: "me", name: "QuietPanda", role: "student", isMe: true } as const;
const other = { id: "reader-specific-2", name: "LoudTiger", role: "student", isMe: false } as const;

/** The community as one student sees it. The two people in it are QuietPanda, who is reading, and LoudTiger. */
export class CommunityServer extends CertificatesServer {
  profile: CommunityProfile = structuredClone(exampleProfile);
  boards: Board[] = [structuredClone(exampleBoard)];
  threads: Thread[] = [{ ...structuredClone(exampleThread), author: other, first: { ...structuredClone(examplePost), author: other } }];
  replies: Post[] = [
    { ...structuredClone(examplePost), id: operationsIds.entry, author: { ...other, name: "Test Tutor", id: "tutor-1", role: "tutor" }, body: "Try https://example.test/plan. <b>It helps</b>", helpful: 0 },
    structuredClone(exampleRemovedReply),
  ];
  history: { revision: number; at: string; body: string; title?: string }[] = [];
  blocks: { authorId: string; name: string; blockedAt: string }[] = [];
  decisions: Decision[] = [];
  reports: { postId: string; reason: string; note: string | null }[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addProfile();
    this.addThreads();
    this.addPosts();
    this.addDecisions();
  }

  private mayWrite(context: BrowserContext) {
    this.learner(context, false);
    const { pseudonym, acceptedVersion, guidelinesVersion, state } = this.profile;
    if (!pseudonym || guidelinesVersion === 0 || acceptedVersion < guidelinesVersion || state === "suspended") throw new Refusal("ACTION_FORBIDDEN");
  }
  private thread(context: BrowserContext, id: string) {
    this.learner(context, false);
    const thread = this.threads.find((one) => one.id === id);
    if (!thread) throw new Refusal("NOT_FOUND");
    return thread;
  }
  /** A moderator reads the earlier texts of a post with a case. */
  protected readsAsModerator: (context: BrowserContext, postId: string) => boolean = () => false;
  private post(context: BrowserContext, id: string) {
    this.learner(context, false);
    const post = [...this.threads.map(({ first }) => first), ...this.replies].find((one) => one.id === id);
    if (!post?.author) throw new Refusal("NOT_FOUND");
    return post;
  }
  /** A post with a phone number waits for a moderator. */
  private newPost(id: string, threadId: string, parentId: string | null, body: string): Post {
    const state = /\d{8}/.test(body) ? "held" : "visible";
    return { id, threadId, parentId, body, author: me, createdAt: examplePost.createdAt, editedAt: null, revision: 1, state, helpful: 0, isHelpfulToMe: false, isAnswer: false, actions: ["edit", "delete"] };
  }

  private addProfile() {
    this.on("GET /community/profile", ({ context }) => {
      this.learner(context, false);
      return ok(communityProfileSchema, this.profile);
    });
    this.on("PUT /community/profile", ({ context, request }) => {
      this.learner(context, false);
      const { pseudonym, acceptedVersion } = read(saveProfileRequestSchema, this.body(request));
      if (pseudonym.toLowerCase() === "loudtiger") throw new Refusal("VALIDATION_FAILED", [{ path: "pseudonym", code: "ALREADY_USED" }]);
      return ok(communityProfileSchema, Object.assign(this.profile, { pseudonym, acceptedVersion, canRenameFrom: "2027-02-04T02:00:00.000Z" }));
    });
    this.on("GET /community/boards", ({ context }) => {
      this.learner(context, false);
      return ok(boardsResponseSchema, { items: this.boards });
    });
    this.on("PUT /community/boards/*/membership", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { isMember } = read(membershipRequestSchema, this.body(request));
      const board = this.boards.find((one) => one.id === id);
      if (!board) throw new Refusal("NOT_FOUND");
      Object.assign(board, { isMember, canPost: isMember });
      return { status: 204 };
    });
  }

  private addThreads() {
    this.on("GET /community/threads", ({ context, query }) => {
      this.learner(context, false);
      const { boardId, q, tag, only } = read(threadsQuerySchema, query);
      const items = this.threads
        .filter((thread) => !boardId || thread.boardId === boardId)
        .filter(({ title, tags, mine, author }) => (!q || title.toLowerCase().includes(q.toLowerCase())) && (!tag || tags.includes(tag)) && (only !== "saved" || mine.isSaved) && (only !== "mine" || author.isMe))
        .map(({ version, board, first, ...summary }) => {
          void version;
          void board;
          return { ...summary, excerpt: first.body?.slice(0, 300) ?? "" };
        });
      return ok(threadsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /community/threads", ({ context, request }) => {
      this.mayWrite(context);
      const { id, boardId, title, body, tags } = read(createThreadRequestSchema, this.body(request));
      const first = { ...this.newPost(id.replace(/^.{8}/, "11111111"), id, null, body), actions: ["edit", "delete", "reply"] as Post["actions"] };
      const thread: Thread = { ...structuredClone(exampleThread), id, boardId, title, tags, author: me, board: this.boards.find((board) => board.id === boardId)!, first, replies: 0, helpful: 0, state: first.state };
      this.threads.unshift(thread);
      return ok(threadSchema, thread, 201);
    });
    this.on("GET /community/threads/*", ({ context, parts: [id] }) => ok(threadSchema, this.thread(context, id!)));
    this.on("GET /community/threads/*/replies", ({ context, query, parts: [id] }) => {
      this.thread(context, id!);
      read(pageQuerySchema, query);
      return ok(repliesResponseSchema, { items: this.replies.filter(({ threadId }) => threadId === id), nextCursor: null });
    });
    this.on("POST /community/threads/*/replies", ({ context, request, parts: [threadId] }) => {
      const thread = this.thread(context, threadId!);
      this.mayWrite(context);
      const { id, parentId, body } = read(createReplyRequestSchema, this.body(request));
      if (thread.isLocked) throw new Refusal("ACTION_FORBIDDEN");
      const post = this.newPost(id, thread.id, parentId, body);
      if (!this.replies.some((one) => one.id === id)) {
        this.replies.push(post);
        thread.replies++;
      }
      return ok(postSchema, post, 201);
    });
    this.on("PUT /community/threads/*/mine", ({ context, request, parts: [id] }) => {
      const thread = this.thread(context, id!);
      thread.mine = read(threadMineRequestSchema, this.body(request));
      return { status: 204 };
    });
    this.on("PUT /community/threads/*/answer", ({ context, request, parts: [id] }) => {
      const thread = this.thread(context, id!);
      const { postId } = read(acceptAnswerRequestSchema, this.body(request));
      for (const reply of this.replies) reply.isAnswer = reply.id === postId;
      thread.isAnswered = postId !== null;
      return { status: 204 };
    });
  }

  private addPosts() {
    this.on("PUT /community/posts/*", ({ context, request, parts: [id] }) => {
      const post = this.post(context, id!);
      const { revision, body, title, tags } = read(editPostRequestSchema, this.body(request));
      if (!post.actions.includes("edit")) throw new Refusal("ACTION_FORBIDDEN");
      if (revision !== post.revision) throw new Refusal("CONFLICT");
      const thread = this.threads.find(({ first }) => first === post);
      this.history.unshift({ revision, at: post.createdAt, body: post.body!, ...(thread && { title: thread.title }) });
      Object.assign(post, { body, revision: revision + 1, editedAt: "2027-01-05T03:00:00.000Z" });
      if (thread && title && tags) Object.assign(thread, { title, tags });
      return ok(postSchema, post);
    });
    this.on("DELETE /community/posts/*", ({ context, query, parts: [id] }) => {
      const post = this.post(context, id!);
      if (!post.actions.includes("delete")) throw new Refusal("ACTION_FORBIDDEN");
      if (Number(query.get("revision")) !== post.revision) throw new Refusal("CONFLICT");
      if (this.threads.some(({ first }) => first === post)) this.threads = this.threads.filter(({ first }) => first !== post);
      else Object.assign(post, { body: null, author: null, state: "deleted", helpful: 0, actions: [] });
      return { status: 204 };
    });
    this.on("GET /community/posts/*/history", ({ context, parts: [id] }) => {
      if (!this.readsAsModerator(context, id!) && !this.post(context, id!).author!.isMe) throw new Refusal("NOT_FOUND");
      return ok(postHistoryResponseSchema, { items: this.history, nextCursor: null });
    });
    this.on("PUT /community/posts/*/helpful", ({ context, request, parts: [id] }) => {
      const post = this.post(context, id!);
      const { isHelpful } = read(helpfulRequestSchema, this.body(request));
      if (isHelpful !== post.isHelpfulToMe) post.helpful += isHelpful ? 1 : -1;
      post.isHelpfulToMe = isHelpful;
      return { status: 204 };
    });
    this.on("POST /community/posts/*/reports", ({ context, request, parts: [id] }) => {
      this.post(context, id!);
      const report = read(reportPostRequestSchema, this.body(request));
      if (this.reports.some(({ postId }) => postId === id)) throw new Refusal("CONFLICT");
      this.reports.push({ postId: id!, ...report });
      return { status: 204 };
    });
  }

  private addDecisions() {
    this.on("GET /community/blocks", ({ context }) => {
      this.learner(context, false);
      return ok(blocksResponseSchema, { items: this.blocks, nextCursor: null });
    });
    this.on("PUT /community/blocks/*", ({ context, request, parts: [authorId] }) => {
      this.learner(context, false);
      const { isBlocked } = read(blockRequestSchema, this.body(request));
      this.blocks = this.blocks.filter((block) => block.authorId !== authorId);
      if (isBlocked) {
        this.blocks.push({ authorId: authorId!, name: other.name, blockedAt: examplePost.createdAt });
        this.replies = this.replies.map((reply) => (reply.author?.id === authorId ? { ...reply, body: null, author: null, actions: [] } : reply));
      }
      return { status: 204 };
    });
    this.on("GET /community/decisions", ({ context }) => {
      this.learner(context, false);
      return ok(decisionsResponseSchema, { items: this.decisions, nextCursor: null });
    });
    this.on("POST /community/decisions/*/appeal", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      read(appealRequestSchema, this.body(request));
      const decision = this.decisions.find((one) => one.id === id);
      if (!decision || decision.appeal !== "none") throw new Refusal("ACTION_FORBIDDEN");
      Object.assign(decision, { appeal: "waiting", canAppealUntil: null });
      return { status: 204 };
    });
  }
}
