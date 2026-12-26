"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { noteColours, noteSchema, studentDocumentSchema, type Note, type StudentDocument } from "../../contracts/learning";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { callApi } from "../identity/api-client";
import { atSignOut } from "../identity/drafts";
import { FormProblem } from "../identity/form-problem";
import { useResource, viewerResource } from "../identity/resource";
import { createStore, useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { zoomSteps } from "./document-view";
import { NoteCard } from "./note-card";
import { NoteForm, notePath, type NoteStart } from "./note-form";
import noteStyles from "./notes.module.css";
import { areasIn, findOnPage, findWords, type Area } from "./page-text";
import { contentPath, usePdf, type PDFDocumentProxy } from "./pdf";
import { PdfPage } from "./pdf-page";
import styles from "./reader.module.css";
import { StudentFrame } from "./student-frame";
import { useNotes } from "./use-notes";
import { cleanWords } from "./words";

/** Which page was open, by document and version. It stays when the language changes. */
const openPages = createStore<Readonly<Record<string, number>>>({});
const zoomChoice = createStore(0);
atSignOut(() => {
  openPages.reset();
  zoomChoice.reset();
});

export const documentPath = (id: string): `/${string}` => `/documents/${encodeURIComponent(id)}`;

const numberIn = (text: string | null) => (text !== null && /^[1-9]\d{0,5}$/.test(text) ? Number(text) : null);

/** P23. Reads the notes of a course, a page at a time. */
export function ReaderPage({ documentId }: { documentId: string }) {
  const locale = useLocale();
  const number = numberIn(useSearchParams().get("number"));
  return <ReaderLoader key={`${documentId} ${number} ${locale}`} documentId={documentId} number={number} />;
}

function ReaderLoader({ documentId, number }: { documentId: string; number: number | null }) {
  const t = useTranslations("reader");
  const locale = useLocale();
  const path = withQuery(documentPath(documentId), { locale, ...(number !== null && { number: String(number) }) });
  const { data, failure, reload } = useOwn(path, studentDocumentSchema);
  const list = destinationPath(locale, "student", "digitalNotes");
  return (
    <StudentFrame
      title={data?.title ?? t("title")}
      isWide
      intro={data && <p className={commerce.note}>{data.courseTitle}</p>}
      back={{ href: list, label: t("toList") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
      gone={{ title: t("gone"), message: t("goneHelp"), href: list, label: t("toList") }}
    >
      {data && (
        <>
          <Versions document={data} />
          <Reader document={data} />
        </>
      )}
    </StudentFrame>
  );
}

function Versions({ document: { id, number, latest, update, lessons, courseId } }: { document: StudentDocument }) {
  const t = useTranslations("reader");
  const locale = useLocale();
  return (
    <>
      {number < latest && (
        <div className={`${commerce.box} ${commerce.warning}`}>
          <p>{t("older", { number, latest })}</p>
          <p>
            <Link href={linkedPagePath(locale, "reader", { documentId: id })}>{t("openNewest")}</Link>
          </p>
        </div>
      )}
      {update && (
        <div className={commerce.box}>
          <p>{t("isNew")}</p>
          {update.change && <p className={commerce.words}>{update.change}</p>}
        </div>
      )}
      {lessons.length > 0 && (
        <p className={commerce.note}>
          {t("usedIn")}{" "}
          {lessons.map((lesson, index) => (
            <span key={lesson.id}>
              {index > 0 && " · "}
              <Link href={linkedPagePath(locale, "lesson", { courseId, lessonId: lesson.id })}>{lesson.title}</Link>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

type Selected = { id: string; page: number; areas: Area[]; quote: string };
type Search = { words: string; found: { page: number; index: number }[]; current: number };

function Reader({ document: { id, number, fileId, canDownload, lastPage, pages } }: { document: StudentDocument }) {
  const t = useTranslations("reader");
  const all = useTranslations();
  const locale = useLocale();
  const { pdf, failure, reload } = usePdf(fileId);
  const total = pdf?.numPages ?? pages;
  const key = `${id} ${number}`;
  const asked = numberIn(useSearchParams().get("page"));
  const [firstPage] = useState(() => openPages.get()[key] ?? asked ?? lastPage);
  const page = Math.min(useStore(openPages)[key] ?? firstPage, total);
  const zoom = useStore(zoomChoice);
  const frame = useRef<HTMLDivElement>(null);
  /** The page that is drawn now. The one before it stays until then. */
  const [drawn, setDrawn] = useState<{ page: number; layer: HTMLElement } | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [writing, setWriting] = useState<{ item: string; start: NoteStart } | null>(null);
  const [search, setSearch] = useState<Search | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const list = useNotes(withQuery("/notes", { locale, documentId: id, number: String(number) }));
  const isGone = usePlace(id, number, page);
  const isFull = useFullScreen(frame);

  const goTo = (next: number) => {
    const target = Math.min(Math.max(1, next), total);
    openPages.set({ ...openPages.get(), [key]: target });
    if (target !== page) setSelected(null);
  };
  const found = useMemo(() => (drawn && search ? findOnPage(drawn.layer, search.words) : []), [drawn, search]);
  const match = search?.found[search.current];
  const place = { kind: "document" as const, documentId: id, number };
  const onPage = list.notes?.filter((note) => note.place.kind === "document" && note.place.page === page) ?? [];
  const bookmark = onPage.find(({ kind }) => kind === "bookmark");
  const written = list.notes?.filter(({ kind }) => kind !== "bookmark") ?? [];

  // What is selected in the text of the page. It stays while a button is pressed.
  useEffect(() => {
    if (!drawn) return;
    const look = () => {
      const selection = getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0).cloneRange();
      if (!range.intersectsNode(drawn.layer)) return;
      if (selection.isCollapsed) return setSelected(null);
      // A selection can begin or end outside the page. Only what is on the page counts.
      const whole = document.createRange();
      whole.selectNodeContents(drawn.layer);
      if (range.compareBoundaryPoints(Range.START_TO_START, whole) < 0) range.setStart(whole.startContainer, whole.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, whole) > 0) range.setEnd(whole.endContainer, whole.endOffset);
      const areas = areasIn(drawn.layer.getBoundingClientRect(), [...range.getClientRects()]);
      const copy = range.cloneContents();
      for (const end of copy.querySelectorAll("br")) end.replaceWith("\n");
      const quote = cleanWords(copy.textContent ?? "").slice(0, 2000).trim();
      if (areas.length > 0 && quote) setSelected({ id: crypto.randomUUID(), page: drawn.page, areas, quote });
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [drawn]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest("input, textarea")) return;
    if (event.key === "ArrowRight") goTo(page + 1);
    else if (event.key === "ArrowLeft") goTo(page - 1);
    else return;
    event.preventDefault();
  };
  /** Pressing a highlight shows its note. The list beside the page does the same by keyboard. */
  const onClick = (event: MouseEvent) => {
    if (!drawn || drawn.page !== page || !getSelection()?.isCollapsed) return;
    const { left, top, width, height } = drawn.layer.getBoundingClientRect();
    const x = (event.clientX - left) / width;
    const y = (event.clientY - top) / height;
    const hit = onPage.find(
      ({ place: at }) => at.kind === "document" && at.areas.some((area) => x >= area.x && x <= area.x + area.width && y >= area.y && y <= area.y + area.height),
    );
    setChosen(hit?.id ?? null);
    if (hit) document.getElementById(`note-${hit.id}`)?.scrollIntoView({ block: "nearest" });
  };

  if (failure || isGone) {
    const problem = failure ?? "gone";
    return (
      <div role="alert" className={commerce.box}>
        <p>{all(`pdf.${problem}`)}</p>
        {problem === "failed" && (
          <div>
            <Button variant="outline" onPress={reload}>
              {all("action.tryAgain")}
            </Button>
          </div>
        )}
      </div>
    );
  }
  if (!pdf) return <p role="status">{all("a11y.loadingContent")}</p>;
  const mine = selected?.page === page ? selected : null;
  // What a search found can be highlighted too, so that it also works without a mouse.
  const foundAreas = match?.page === page ? found[match.index] : undefined;
  return (
    <div className={styles.columns}>
      <div ref={frame} className={styles.reader} data-full={isFull || undefined} onKeyDown={onKeyDown}>
        <div role="group" aria-label={t("tools")} className={styles.tools}>
          <Button variant="outline" isDisabled={page === 1} onPress={() => goTo(page - 1)}>
            {all("pdf.previous")}
          </Button>
          <Button variant="outline" isDisabled={page === total} onPress={() => goTo(page + 1)}>
            {all("pdf.next")}
          </Button>
          <PageField key={page} page={page} total={total} onChange={goTo} />
          <Button variant="outline" isDisabled={zoom === 0} onPress={() => zoomChoice.set(zoom - 1)}>
            {all("pdf.zoomOut")}
          </Button>
          <Button variant="outline" isDisabled={zoom === zoomSteps.length - 1} onPress={() => zoomChoice.set(zoom + 1)}>
            {all("pdf.zoomIn")}
          </Button>
          <Bookmark key={`bookmark ${page}`} page={page} place={place} bookmark={bookmark} isReady={list.notes !== null} onAdded={list.put} onRemoved={list.remove} />
          {/* Phones that cannot do it do not get the button. */}
          {document.fullscreenEnabled && (
            <Button variant="outline" onPress={() => void (isFull ? document.exitFullscreen() : frame.current?.requestFullscreen())}>
              {t(isFull ? "leaveFull" : "full")}
            </Button>
          )}
          {canDownload && (
            <a className={styles.download} href={`${contentPath(fileId)}?download=1`} download>
              {t("download")}
            </a>
          )}
        </div>
        <SearchBar pdf={pdf} search={search} page={page} onSearch={setSearch} onOpen={goTo} />
        <p role="status" className={styles.hidden}>
          {all("pdf.page", { number: page, total })}
        </p>
        <HighlightBar
          key={mine?.id ?? `${match?.page} ${match?.index}`}
          selected={mine ?? (foundAreas ? { page, areas: foundAreas, quote: search!.words } : null)}
          place={place}
          onAdded={(note) => {
            list.put(note);
            setSelected(null);
            getSelection()?.removeAllRanges();
          }}
          onWrite={(start) => {
            if (isFull) void document.exitFullscreen();
            setWriting({ item: `note new ${key} ${page} ${start.place.kind === "document" ? JSON.stringify(start.place.areas[0]) : ""}`, start });
            setSelected(null);
          }}
        />
        <div onClick={onClick}>
          <PdfPage
            pdf={pdf}
            number={page}
            zoom={zoomSteps[zoom]!}
            onText={(layer) => setDrawn({ page, layer })}
            marks={
              drawn?.page === page && (
                <>
                  {onPage.map(
                    (note) =>
                      note.place.kind === "document" &&
                      note.place.areas.map((area, index) => <Mark key={`${note.id} ${index}`} area={area} colour={note.colour} isCurrent={note.id === chosen} />),
                  )}
                  {found.flatMap((areas, index) =>
                    areas.map((area, part) => <Mark key={`${index} ${part}`} area={area} isCurrent={match?.page === page && match.index === index} />),
                  )}
                </>
              )
            }
          />
        </div>
      </div>
      <aside aria-label={t("myNotes")} className={styles.side}>
        {writing ? (
          <NoteForm key={writing.item} item={writing.item} note={null} start={writing.start} onSaved={list.put} onClose={() => setWriting(null)} />
        ) : (
          <div>
            <Button
              variant="outline"
              onPress={() =>
                setWriting({ item: `note new ${key} ${page}`, start: { kind: "note", colour: "yellow", place: { ...place, page, areas: [], quote: null } } })
              }
            >
              {t("writeForPage", { page })}
            </Button>
          </div>
        )}
        {list.hasFailed ? (
          <div role="alert" className={commerce.row}>
            <p>{t("notesFailed")}</p>
            <Button variant="outline" onPress={list.reload}>
              {all("action.tryAgain")}
            </Button>
          </div>
        ) : (
          <Tabs
            label={t("myNotes")}
            items={[
              {
                id: "page",
                label: t("thisPage"),
                content: (
                  <NoteList
                    notes={onPage.filter(({ kind }) => kind !== "bookmark")}
                    empty={t("nothingOnPage")}
                    chosen={chosen}
                    onChanged={list.put}
                    onDeleted={list.remove}
                  />
                ),
              },
              {
                id: "all",
                label: t("allPages", { count: written.length }),
                content: (
                  <NoteList
                    notes={written.toSorted((a, b) => pageOf(a) - pageOf(b))}
                    empty={t("nothingYet")}
                    chosen={chosen}
                    onOpen={(note) => {
                      goTo(pageOf(note));
                      setChosen(note.id);
                    }}
                    onChanged={list.put}
                    onDeleted={list.remove}
                  />
                ),
              },
            ]}
          />
        )}
      </aside>
    </div>
  );
}

const pageOf = ({ place }: Note) => (place.kind === "document" ? place.page : 0);

function Mark({ area, colour, isCurrent }: { area: Area; colour?: Note["colour"]; isCurrent: boolean }) {
  const part = (value: number) => `${value * 100}%`;
  return (
    <span
      aria-hidden="true"
      className={noteStyles.mark}
      data-colour={colour}
      data-found={colour === undefined || undefined}
      data-current={isCurrent || undefined}
      style={{ left: part(area.x), top: part(area.y), width: part(area.width), height: part(area.height) }}
    />
  );
}

/** Tells the server which page is open, so that reading goes on there. True once the document cannot be opened any more. */
function usePlace(id: string, number: number, page: number) {
  const [isGone, setIsGone] = useState(false);
  const saved = useRef<number | null>(null);
  const latest = useRef(page);
  const saveNow = useRef<(outlivesPage?: boolean) => Promise<void>>(null);
  useEffect(() => {
    const save = async (outlivesPage = false) => {
      if (saved.current === latest.current) return;
      const sent = latest.current;
      saved.current = sent;
      const result = await callApi({ method: "PUT", path: `${documentPath(id)}/place`, body: { number, page: sent }, outlivesPage });
      if (result.ok) return;
      // It goes with the next page that is opened.
      saved.current = null;
      if (result.failure.code === "NOT_FOUND") setIsGone(true);
      if (result.failure.code === "UNAUTHENTICATED") void viewerResource.load();
    };
    saveNow.current = save;
    const leave = () => document.visibilityState === "hidden" && void save(true);
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      void save(true);
    };
  }, [id, number]);
  // Not for each page that is only turned past.
  useEffect(() => {
    latest.current = page;
    const timer = setTimeout(() => void saveNow.current?.(), 1000);
    return () => clearTimeout(timer);
  }, [page]);
  return isGone;
}

function useFullScreen(frame: { current: HTMLElement | null }) {
  const [isFull, setIsFull] = useState(false);
  const { data } = useResource(viewerResource);
  const isSignedOut = data !== null && data.viewer === null;
  useEffect(() => {
    const look = () => setIsFull(document.fullscreenElement !== null && document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", look);
    return () => document.removeEventListener("fullscreenchange", look);
  }, [frame]);
  // Signing in again is asked on the page, which full screen would hide.
  useEffect(() => {
    if (isSignedOut && document.fullscreenElement) void document.exitFullscreen();
  }, [isSignedOut]);
  return isFull;
}

function PageField({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const t = useTranslations("reader");
  const [text, setText] = useState(String(page));
  return (
    <form
      className={styles.pageField}
      onSubmit={(event) => {
        event.preventDefault();
        const wanted = numberIn(text.trim());
        if (wanted === null) return setText(String(page));
        onChange(wanted);
        setText(String(Math.min(wanted, total)));
      }}
    >
      <label>
        {t("pageField")} <input inputMode="numeric" value={text} maxLength={5} onChange={(event) => setText(event.target.value)} />
      </label>
      <span>{t("of", { total })}</span>
      <Button type="submit" variant="outline">
        {t("go")}
      </Button>
    </form>
  );
}

type BookmarkProps = {
  page: number;
  place: { kind: "document"; documentId: string; number: number };
  bookmark: Note | undefined;
  isReady: boolean;
  onAdded: (note: Note) => void;
  onRemoved: (id: string) => void;
};

function Bookmark({ page, place, bookmark, isReady, onAdded, onRemoved }: BookmarkProps) {
  const t = useTranslations("reader");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [id] = useState(() => crypto.randomUUID());
  const change = async () => {
    if (bookmark) {
      const result = await send({ method: "DELETE", path: notePath(bookmark.id) });
      if (result?.ok) onRemoved(bookmark.id);
      return;
    }
    const result = await send({
      method: "POST",
      path: withQuery("/notes", { locale }),
      body: { id, kind: "bookmark", text: null, colour: "yellow", folderId: null, place: { ...place, page, areas: [], quote: null } },
      reply: noteSchema,
      isKeyed: true,
    });
    if (result?.ok) onAdded(result.data);
  };
  return (
    <>
      <Button variant="outline" aria-pressed={bookmark !== undefined} isBusy={isPending} isDisabled={!isReady || waitSeconds > 0} onPress={() => void change()}>
        {t("bookmark")}
      </Button>
      {failure && <FormProblem failure={failure} waitSeconds={waitSeconds} />}
    </>
  );
}

type HighlightBarProps = {
  selected: { page: number; areas: Area[]; quote: string } | null;
  place: { kind: "document"; documentId: string; number: number };
  onAdded: (note: Note) => void;
  onWrite: (start: NoteStart) => void;
};

function HighlightBar({ selected, place, onAdded, onWrite }: HighlightBarProps) {
  const t = useTranslations("reader");
  const n = useTranslations("notes");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  // The same one when a press is repeated because its reply was lost.
  const [id] = useState(() => crypto.randomUUID());
  if (!selected) return <p className={commerce.note}>{t("selectHelp")}</p>;
  const at = { ...place, page: selected.page, areas: selected.areas, quote: selected.quote };
  const add = async (colour: Note["colour"]) => {
    const result = await send({
      method: "POST",
      path: withQuery("/notes", { locale }),
      body: { id, kind: "highlight", text: null, colour, folderId: null, place: at },
      reply: noteSchema,
      isKeyed: true,
    });
    if (result?.ok) onAdded(result.data);
  };
  return (
    <div role="group" aria-label={t("highlight")} className={styles.highlight}>
      <span>{t("highlight")}</span>
      {noteColours.map((colour) => (
        <Button key={colour} variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void add(colour)}>
          <span className={noteStyles.colour} data-colour={colour} aria-hidden="true" /> {n(`colours.${colour}`)}
        </Button>
      ))}
      <Button variant="outline" onPress={() => onWrite({ kind: "note", colour: "yellow", place: at })}>
        {t("writeAbout")}
      </Button>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
    </div>
  );
}

type SearchBarProps = {
  pdf: PDFDocumentProxy;
  search: Search | null;
  page: number;
  onSearch: (search: Search | null) => void;
  onOpen: (page: number) => void;
};

function SearchBar({ pdf, search, page, onSearch, onOpen }: SearchBarProps) {
  const t = useTranslations("reader");
  const [words, setWords] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const texts = useRef<string[] | null>(null);

  const go = (next: Search, current: number) => {
    onSearch({ ...next, current });
    onOpen(next.found[current]!.page);
  };
  const start = async () => {
    if (isBusy) return;
    const wanted = words.trim();
    if (!wanted) return onSearch(null);
    setIsBusy(true);
    setHasFailed(false);
    try {
      if (!texts.current) {
        const read: string[] = [];
        for (let number = 1; number <= pdf.numPages; number++) {
          const content = await (await pdf.getPage(number)).getTextContent();
          read.push(content.items.map((item) => ("str" in item ? item.str : "")).join(""));
        }
        texts.current = read;
      }
      const found = texts.current.flatMap((text, place) => findWords(text, wanted).map((_, index) => ({ page: place + 1, index })));
      const next = { words: wanted, found, current: 0 };
      if (found.length === 0) onSearch(next);
      // From the open page on, and from the first page after the last.
      else go(next, Math.max(0, found.findIndex((match) => match.page >= page)));
    } catch {
      setHasFailed(true);
    }
    setIsBusy(false);
  };
  const count = search?.found.length ?? 0;
  return (
    <form
      role="search"
      aria-label={t("search")}
      className={styles.search}
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <TextField
        type="search"
        label={t("search")}
        value={words}
        maxLength={100}
        onChange={(value) => {
          setWords(value);
          if (!value) onSearch(null);
        }}
      />
      <Button type="submit" variant="outline" isBusy={isBusy}>
        {t("find")}
      </Button>
      {search && count > 1 && (
        <>
          <Button variant="outline" onPress={() => go(search, (search.current - 1 + count) % count)}>
            {t("previousMatch")}
          </Button>
          <Button variant="outline" onPress={() => go(search, (search.current + 1) % count)}>
            {t("nextMatch")}
          </Button>
        </>
      )}
      <p role="status">
        {hasFailed
          ? t("searchFailed")
          : search && (count === 0 ? t("notFound", { words: search.words }) : t("found", { current: search.current + 1, count, page: search.found[search.current]!.page }))}
      </p>
    </form>
  );
}

type NoteListProps = {
  notes: Note[];
  empty: string;
  chosen: string | null;
  onOpen?: (note: Note) => void;
  onChanged: (note: Note) => void;
  onDeleted: (id: string) => void;
};

function NoteList({ notes, empty, chosen, onOpen, onChanged, onDeleted }: NoteListProps) {
  const t = useTranslations("reader");
  if (notes.length === 0) return <p className={commerce.note}>{empty}</p>;
  return (
    <ul className={styles.notes}>
      {notes.map((note) => (
        <NoteCard key={note.id} note={note} isCurrent={note.id === chosen} onChanged={onChanged} onDeleted={onDeleted}>
          {onOpen && (
            <div>
              <Button onPress={() => onOpen(note)}>{t("toPage", { page: pageOf(note) })}</Button>
            </div>
          )}
        </NoteCard>
      ))}
    </ul>
  );
}
