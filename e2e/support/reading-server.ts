import type { BrowserContext } from "@playwright/test";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import {
  createNoteRequestSchema,
  documentPlaceRequestSchema,
  documentQuerySchema,
  documentsQuerySchema,
  documentsResponseSchema,
  foldersResponseSchema,
  folderSchema,
  noteSchema,
  notesQuerySchema,
  notesResponseSchema,
  refundUsageSchema,
  saveFolderRequestSchema,
  saveNoteRequestSchema,
  studentDocumentSchema,
  studentDocumentSummarySchema,
  type Note,
  type RefundUsage,
  type StudentDocument,
} from "../../src/contracts/learning";
import type { Locale } from "../../src/i18n/locales";
import * as examples from "../../tests/support/learning-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { LessonsServer } from "./lessons-server";
import { islandNotes } from "./made-up-pdf";
import { ok, read } from "./site-server";

/** The notes of a course that the student reads, and what the student writes. */
export class ReadingServer extends LessonsServer {
  notes: Note[] = [];
  usage: RefundUsage = examples.exampleUsage;
  folders: { id: string; name: string }[] = [];
  /** What a test changes about the document. */
  documentChange: Partial<StudentDocument> = {};
  /** The page that was open last, by version. */
  readonly places = new Map<number, number>();

  constructor(identity: IdentityServer) {
    super(identity);
    this.addFile(examples.exampleDocument.file!, islandNotes);
    this.addReading();
    this.addNotes();
    this.on("GET /managed-refunds/*/usage", ({ context, parts: [id] }) => {
      this.asStaff(context, "refund.approve");
      if (id !== this.managedRefund.id) throw new Refusal("NOT_FOUND");
      return ok(refundUsageSchema, this.usage);
    });
  }

  protected override mayRead(context: BrowserContext, fileId: string) {
    const viewer = this.identity.readyViewer(context);
    // The student sees files of the course only while they have it.
    if (fileId === examples.learningIds.file && viewer?.workspaces.includes("student") && !this.hasAccess) return false;
    return super.mayRead(context, fileId);
  }

  private document(locale: Locale, number?: number): StudentDocument {
    const document = { ...examples.exampleStudentDocument(locale), ...this.documentChange };
    if (number !== undefined && number > document.latest) throw new Refusal("NOT_FOUND");
    const shown = number ?? document.latest;
    return { ...document, number: shown, update: shown < document.latest ? null : document.update, lastPage: this.places.get(shown) ?? document.lastPage };
  }

  /** As the server shows it now: the place closes with the access. */
  protected shownNote(note: Note): Note {
    if (note.place.kind === "none") return { ...note, placeTitle: null, canOpenPlace: false };
    const place = note.place.kind === "document" && !this.hasAccess ? { ...note.place, quote: null } : note.place;
    return { ...note, place, canOpenPlace: this.hasAccess };
  }

  private addReading() {
    this.on("GET /documents", ({ context, query }) => {
      this.learner(context, false);
      const { locale } = read(documentsQuerySchema, query);
      const { id, courseId, courseTitle, title, number, pages, language, update } = this.document(locale);
      const items = this.hasAccess ? [studentDocumentSummarySchema.parse({ id, courseId, courseTitle, title, number, pages, language, update })] : [];
      return ok(documentsResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /documents/*", ({ context, query, parts: [id] }) => {
      this.learner(context);
      const { locale, number } = read(documentQuerySchema, query);
      if (id !== examples.learningIds.document) throw new Refusal("NOT_FOUND");
      return ok(studentDocumentSchema, this.document(locale, number));
    });
    this.on("PUT /documents/*/place", ({ context, request }) => {
      this.learner(context);
      const { number, page } = read(documentPlaceRequestSchema, this.body(request));
      this.places.set(number, page);
      return { status: 204 };
    });
  }

  private addNotes() {
    const find = (id: string) => {
      const note = this.notes.find((candidate) => candidate.id === id);
      if (!note) throw new Refusal("NOT_FOUND");
      return note;
    };
    const titleOf = (place: Note["place"], locale: Locale) => {
      if (place.kind === "none") return null;
      if (place.kind === "document") return examples.exampleStudentDocument(locale).title;
      return this.lessonFor(place.lessonId, locale).title;
    };
    this.on("GET /notes", ({ context, query }) => {
      this.learner(context, false);
      const { kind, folderId, courseId, lessonId, documentId, number, q, locale } = read(notesQuerySchema, query);
      const items = this.notes
        .filter(({ place, ...note }) => {
          if (kind && note.kind !== kind) return false;
          if (folderId && note.folderId !== folderId) return false;
          if (documentId && !(place.kind === "document" && place.documentId === documentId && (!number || place.number === number))) return false;
          if (lessonId && !(place.kind === "lesson" && place.lessonId === lessonId)) return false;
          if (courseId && place.kind === "none") return false;
          return !q || (note.text ?? "").toLowerCase().includes(q.toLowerCase());
        })
        .map((note) => ({ ...this.shownNote(note), placeTitle: titleOf(note.place, locale) }));
      return ok(notesResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /notes/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      return ok(noteSchema, this.shownNote(find(id!)));
    });
    this.on("POST /notes", ({ context, query, request }) => {
      const { locale } = read(localeQuerySchema, query);
      const sent = read(createNoteRequestSchema, this.body(request));
      this.learner(context, sent.place.kind !== "none");
      const known = this.notes.find(({ id }) => id === sent.id);
      if (known) return ok(noteSchema, this.shownNote(known), 201);
      const note: Note = { ...sent, version: 1, placeTitle: titleOf(sent.place, locale), canOpenPlace: sent.place.kind !== "none", createdAt: this.now(), updatedAt: this.now() };
      this.notes.unshift(note);
      return ok(noteSchema, note, 201);
    });
    this.on("PUT /notes/*", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const note = find(id!);
      const { version, ...sent } = read(saveNoteRequestSchema, this.body(request));
      if (version !== note.version) throw new Refusal("CONFLICT");
      Object.assign(note, sent, { version: version + 1, updatedAt: this.now() });
      return ok(noteSchema, this.shownNote(note));
    });
    this.on("DELETE /notes/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      this.notes = this.notes.filter((note) => note.id !== id);
      return { status: 204 };
    });
    const shownFolder = ({ id, name }: { id: string; name: string }) => ({ id, name, notes: this.notes.filter(({ folderId }) => folderId === id).length });
    this.on("GET /note-folders", ({ context }) => {
      this.learner(context, false);
      return ok(foldersResponseSchema, { items: this.folders.map(shownFolder) });
    });
    this.on("PUT /note-folders/*", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      const { name } = read(saveFolderRequestSchema, this.body(request));
      this.folders = [...this.folders.filter((folder) => folder.id !== id), { id: id!, name }].sort((a, b) => a.name.localeCompare(b.name));
      return ok(folderSchema, shownFolder({ id: id!, name }));
    });
    this.on("DELETE /note-folders/*", ({ context, parts: [id] }) => {
      this.learner(context, false);
      this.folders = this.folders.filter((folder) => folder.id !== id);
      for (const note of this.notes) if (note.folderId === id) note.folderId = null;
      return { status: 204 };
    });
  }
}
