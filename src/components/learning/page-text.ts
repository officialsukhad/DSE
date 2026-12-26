import type { NotePlace } from "../../contracts/learning";

export type Area = Extract<NotePlace, { kind: "document" }>["areas"][number];

/** Letters to compare, each with its place in the text. Spaces are left out, because a PDF breaks lines and words anywhere. */
export function lettersOf(text: string): { letters: string; places: number[] } {
  let letters = "";
  const places: number[] = [];
  let place = 0;
  for (const character of text) {
    for (const letter of character.normalize("NFKC").toLowerCase()) {
      if (/\s/.test(letter)) continue;
      letters += letter;
      for (let unit = 0; unit < letter.length; unit++) places.push(place);
    }
    place += character.length;
  }
  return { letters, places };
}

/** Where the words are in the text, from the first letter to after the last. */
export function findWords(text: string, words: string): [from: number, to: number][] {
  const { letters: wanted } = lettersOf(words);
  if (wanted === "") return [];
  const { letters, places } = lettersOf(text);
  const found: [number, number][] = [];
  for (let at = letters.indexOf(wanted); at >= 0; at = letters.indexOf(wanted, at + wanted.length)) {
    const last = places[at + wanted.length - 1]!;
    found.push([places[at]!, last + (text.codePointAt(last)! > 0xffff ? 2 : 1)]);
  }
  return found;
}

const round = (value: number) => Math.min(1, Math.max(0, Math.round(value * 10_000) / 10_000));

/** The rectangles of a selection, in parts of the page. Those that follow each other on a line become one. 100 at most. */
export function areasIn(page: DOMRect, rectangles: readonly DOMRect[]): Area[] {
  const lines: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const { left, right, top, bottom } of rectangles) {
    if (right - left < 1 || bottom - top < 1) continue;
    const line = lines.find((other) => {
      const shared = Math.min(bottom, other.bottom) - Math.max(top, other.top);
      const height = Math.min(bottom - top, other.bottom - other.top);
      return shared > height / 2 && left <= other.right + height && right >= other.left - height;
    });
    if (!line) {
      lines.push({ left, right, top, bottom });
      continue;
    }
    line.left = Math.min(line.left, left);
    line.right = Math.max(line.right, right);
    line.top = Math.min(line.top, top);
    line.bottom = Math.max(line.bottom, bottom);
  }
  return lines
    .map(({ left, right, top, bottom }) => {
      const x = round((left - page.left) / page.width);
      const y = round((top - page.top) / page.height);
      return { x, y, width: round((right - page.left) / page.width - x), height: round((bottom - page.top) / page.height - y) };
    })
    .filter(({ width, height }) => width > 0 && height > 0)
    .slice(0, 100);
}

/** Where the words are on a page that is drawn, one list of rectangles for each time they are found. */
export function findOnPage(layer: HTMLElement, words: string): Area[][] {
  const nodes: { node: Text; from: number }[] = [];
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    nodes.push({ node, from: text.length });
    text += node.data;
  }
  const at = (place: number) => {
    const { node, from } = nodes.findLast((candidate) => candidate.from <= place)!;
    return { node, offset: place - from };
  };
  const page = layer.getBoundingClientRect();
  return findWords(text, words).map(([from, to]) => {
    const range = document.createRange();
    const start = at(from);
    const end = at(to - 1);
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset + 1);
    return areasIn(page, [...range.getClientRects()]);
  });
}
