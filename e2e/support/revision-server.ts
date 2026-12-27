import type { BrowserContext } from "@playwright/test";
import {
  cardBoxDays,
  createFlashcardRequestSchema,
  createRevisionTaskRequestSchema,
  flashcardSchema,
  flashcardsQuerySchema,
  flashcardsResponseSchema,
  mistakeSchema,
  mistakesQuerySchema,
  mistakesResponseSchema,
  rateFlashcardRequestSchema,
  revisionTaskSchema,
  revisionTasksQuerySchema,
  revisionTasksResponseSchema,
  saveFlashcardRequestSchema,
  saveMistakeRequestSchema,
  saveRevisionTaskRequestSchema,
  type Flashcard,
  type Mistake,
  type RevisionTask,
} from "../../src/contracts/assessment";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import { AttemptsServer } from "./attempts-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const dayIn = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(Date.now() + days * 86_400_000);

/** The Mistake Book, the revision tasks and the flashcards of a student. */
export class RevisionServer extends AttemptsServer {
  mistakes: Mistake[] = [];
  revisionTasks: RevisionTask[] = [];
  cards: Flashcard[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addMistakes();
    this.addRevisionTasks();
    this.addCards();
  }

  private one<Item extends { id: string; version: number }>(context: BrowserContext, items: Item[], id: string, version?: number): Item {
    this.learner(context, false);
    const found = items.find((item) => item.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    if (version !== undefined && version !== found.version) throw new Refusal("CONFLICT");
    return found;
  }
  /** Also what another device does. */
  edit<Item extends { version: number }>(item: Item, change: Partial<Item>): Item {
    return Object.assign(item, change, { version: item.version + 1 });
  }

  private addMistakes() {
    this.on("GET /mistakes", ({ context, query }) => {
      this.learner(context, false);
      const { resolved, reason, subject } = read(mistakesQuerySchema, query);
      const items = this.mistakes.filter((one) => this.hasAccess && one.isResolved === resolved && (!reason || one.reason === reason) && (!subject || one.subject === subject));
      return ok(mistakesResponseSchema, { items, nextCursor: null });
    });
    this.on("PUT /mistakes/*", ({ context, query, request, parts: [id] }) => {
      read(localeQuerySchema, query);
      const { version, ...change } = read(saveMistakeRequestSchema, this.body(request));
      return ok(mistakeSchema, this.edit(this.one(context, this.mistakes, id!, version), change));
    });
  }

  private addRevisionTasks() {
    this.on("GET /revision-tasks", ({ context, query }) => {
      this.learner(context, false);
      const { done } = read(revisionTasksQuerySchema, query);
      return ok(revisionTasksResponseSchema, { items: this.revisionTasks.filter(({ isDone }) => done === undefined || isDone === done), nextCursor: null });
    });
    this.on("POST /revision-tasks", ({ context, request }) => {
      this.learner(context, false);
      const asked = read(createRevisionTaskRequestSchema, this.body(request));
      const { about } = asked;
      const open = this.revisionTasks.find((task) => !task.isDone && about.kind === "mistake" && task.about.kind === "mistake" && task.about.mistakeId === about.mistakeId);
      if (open) return ok(revisionTaskSchema, open, 201);
      const task = { ...asked, version: 1, isDone: false };
      this.revisionTasks.push(task);
      return ok(revisionTaskSchema, task, 201);
    });
    this.on("PUT /revision-tasks/*", ({ context, request, parts: [id] }) => {
      const { version, ...change } = read(saveRevisionTaskRequestSchema, this.body(request));
      return ok(revisionTaskSchema, this.edit(this.one(context, this.revisionTasks, id!, version), change));
    });
    this.on("DELETE /revision-tasks/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      this.revisionTasks = this.revisionTasks.filter((task) => task.id !== id);
      return { status: 204 };
    });
  }

  private addCards() {
    this.on("GET /flashcards", ({ context, query }) => {
      this.learner(context, false);
      const { due, subject, q } = read(flashcardsQuerySchema, query);
      const isDue = ({ dueOn }: Flashcard) => dueOn <= dayIn(0);
      const items = this.cards.filter(
        (card) => (!due || isDue(card)) && (!subject || card.subject === subject) && (!q || `${card.front} ${card.back}`.toLowerCase().includes(q.toLowerCase())),
      );
      return ok(flashcardsResponseSchema, { items, nextCursor: null, dueCount: this.cards.filter(isDue).length });
    });
    this.on("POST /flashcards", ({ context, request }) => {
      this.learner(context, false);
      const card: Flashcard = { ...read(createFlashcardRequestSchema, this.body(request)), version: 1, box: 0, dueOn: dayIn(0), lastRating: null };
      this.cards.unshift(card);
      return ok(flashcardSchema, card, 201);
    });
    this.on("PUT /flashcards/*", ({ context, request, parts: [id] }) => {
      const { version, ...change } = read(saveFlashcardRequestSchema, this.body(request));
      return ok(flashcardSchema, this.edit(this.one(context, this.cards, id!, version), change));
    });
    this.on("POST /flashcards/*/ratings", ({ context, request, parts: [id] }) => {
      const { version, rating } = read(rateFlashcardRequestSchema, this.body(request));
      const card = this.one(context, this.cards, id!, version);
      const box = Math.min({ again: 0, hard: Math.max(card.box, 1), good: card.box + 1, easy: card.box + 2 }[rating], cardBoxDays.length - 1);
      return ok(flashcardSchema, this.edit(card, { box, dueOn: dayIn(cardBoxDays[box]!), lastRating: rating }));
    });
    this.on("DELETE /flashcards/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      this.cards = this.cards.filter((card) => card.id !== id);
      return { status: 204 };
    });
  }
}
