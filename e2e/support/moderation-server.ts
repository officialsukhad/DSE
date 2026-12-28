import type { BrowserContext } from "@playwright/test";
import {
  casesQuerySchema,
  createBoardRequestSchema,
  managedBoardSchema,
  managedBoardsResponseSchema,
  moderationActionRequestSchema,
  moderationCaseSchema,
  moderationCaseSummarySchema,
  moderationCasesResponseSchema,
  revealAuthorRequestSchema,
  revealAuthorResponseSchema,
  saveBoardRequestSchema,
  type ManagedBoard,
  type ModerationCase,
} from "../../src/contracts/community";
import { exampleManagedBoard, exampleModerationCase, operationsIds } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { JupasServer } from "./jupas-server";
import { ok, read } from "./site-server";

/** Moderation and boards. Whoever is signed in decides as "Test Moderator". */
export class ModerationServer extends JupasServer {
  moderationCases: ModerationCase[] = [structuredClone(exampleModerationCase)];
  managedBoards: ManagedBoard[] = [structuredClone(exampleManagedBoard)];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addCases();
    this.addBoards();
  }

  protected override readsAsModerator = (context: BrowserContext, postId: string) => {
    if (!this.moderationCases.some(({ post }) => post.id === postId)) return false;
    this.staff(context, "community.moderate");
    return true;
  };

  private moderationCase(context: BrowserContext, id: string | undefined) {
    this.staff(context, "community.moderate");
    const found = this.moderationCases.find((one) => one.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }

  private addCases() {
    this.on("GET /moderation-cases", ({ context, query }) => {
      this.staff(context, "community.moderate");
      const { state, kind } = read(casesQuerySchema, query);
      const fields = Object.keys(moderationCaseSummarySchema.shape);
      const items = this.moderationCases
        .filter((one) => one.state === state && (!kind || one.kind === kind))
        .map((one) => Object.fromEntries(Object.entries(one).filter(([key]) => fields.includes(key))));
      return ok(moderationCasesResponseSchema, { items: items as never, nextCursor: null });
    });
    this.on("GET /moderation-cases/*", ({ context, parts: [id] }) => ok(moderationCaseSchema, this.moderationCase(context, id)));
    this.on("POST /moderation-cases/*/actions", ({ context, request, parts: [id] }) => {
      const found = this.moderationCase(context, id);
      const { action, version, reason, note } = read(moderationActionRequestSchema, this.body(request));
      if (found.version !== version) throw new Refusal("CONFLICT");
      if (!found.actions.includes(action)) throw new Refusal("ACTION_FORBIDDEN");
      const state = ({ hide: "hidden", remove: "removed" } as Record<string, "hidden" | "removed">)[action] ?? found.post.state;
      Object.assign(found, { version: version + 1, state: "closed", actions: [], post: { ...found.post, state } });
      found.history.unshift({ at: found.createdAt, byName: "Test Moderator", action, reason, note });
      return ok(moderationCaseSchema, found);
    });
    this.on("POST /moderation-cases/*/author", ({ context, request, parts: [id] }) => {
      this.moderationCase(context, id);
      this.staff(context, "learner.view");
      read(revealAuthorRequestSchema, this.body(request));
      this.proven(context);
      return ok(revealAuthorResponseSchema, { learnerId: operationsIds.learner, name: "Test Student" });
    });
  }

  private addBoards() {
    this.on("GET /managed-boards", ({ context }) => {
      this.staff(context, "community.manage");
      return ok(managedBoardsResponseSchema, { items: this.managedBoards, nextCursor: null });
    });
    this.on("POST /managed-boards", ({ context, request }) => {
      this.staff(context, "community.manage");
      const board = read(createBoardRequestSchema, this.body(request));
      if ((board.kind === "subject") !== (board.subject !== null)) throw new Refusal("VALIDATION_FAILED", [{ path: "subject", code: "REQUIRED" }]);
      this.proven(context);
      const created: ManagedBoard = { ...board, id: this.newId(), version: 1, isOpen: true, members: 0 };
      this.managedBoards.push(created);
      return ok(managedBoardSchema, created, 201);
    });
    this.on("PUT /managed-boards/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "community.manage");
      const { version, ...board } = read(saveBoardRequestSchema, this.body(request));
      const found = this.managedBoards.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      this.proven(context);
      return ok(managedBoardSchema, Object.assign(found, board, { version: version + 1 }));
    });
  }
}
