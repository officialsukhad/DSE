import type { Paragraph } from "./draft-keeper";
import { cleanWords } from "./words";

/** One text for one box. A blank line stands between two paragraphs. */
export const textOf = (paragraphs: readonly Pick<Paragraph, "text">[]) => paragraphs.map(({ text }) => text).join("\n\n");

const piecesOf = (text: string) =>
  cleanWords(text)
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .map((piece) => piece.trim())
    .filter(Boolean);

/**
 * The paragraphs of a text. One that was there before keeps its identifier while it is edited, so that two versions can be compared.
 * What stands before and after the change is the same, and in between the first new paragraph follows the first old one.
 */
export function paragraphsOf(text: string, before: readonly Paragraph[], newId: () => string = () => crypto.randomUUID()): Paragraph[] {
  const pieces = piecesOf(text);
  const shorter = Math.min(pieces.length, before.length);
  let start = 0;
  while (start < shorter && pieces[start] === before[start]!.text) start++;
  let end = 0;
  while (end < shorter - start && pieces.at(-1 - end) === before.at(-1 - end)!.text) end++;
  const changed = before.slice(start, before.length - end);
  return pieces.map((piece, index) => {
    if (index < start) return before[index]!;
    const fromEnd = pieces.length - index;
    if (fromEnd <= end) return before[before.length - fromEnd]!;
    return { id: changed[index - start]?.id ?? newId(), text: piece };
  });
}

/** Words in English and characters in Chinese. A text can have both. */
export function countWriting(text: string) {
  const words = text.match(/(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+(?:['’.,-](?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+)*/gu)?.length ?? 0;
  const characters = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const marks = text.match(/[\p{P}\p{S}]/gu)?.length ?? 0;
  return { words, characters, withPunctuation: characters + words + marks };
}

export type ComparedRow = { id: string; before: string | null; after: string | null; change: "same" | "changed" | "added" | "removed" };

/** Two versions beside each other, paragraph by paragraph, in the order of the later one. */
export function compareWriting(before: readonly Paragraph[], after: readonly Paragraph[]): ComparedRow[] {
  const kept = new Set(after.map(({ id }) => id));
  const rows: ComparedRow[] = [];
  let next = 0;
  const addRemoved = (until: number) => {
    for (; next < until; next++) {
      const { id, text } = before[next]!;
      if (!kept.has(id)) rows.push({ id, before: text, after: null, change: "removed" });
    }
  };
  for (const { id, text } of after) {
    const place = before.findIndex((other) => other.id === id);
    if (place < 0) {
      rows.push({ id, before: null, after: text, change: "added" });
      continue;
    }
    addRemoved(place);
    rows.push({ id, before: before[place]!.text, after: text, change: before[place]!.text === text ? "same" : "changed" });
  }
  addRemoved(before.length);
  return rows;
}
