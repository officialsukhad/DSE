export type Piece = { kind: "words" | "formula"; text: string };

const formula = /\\\(([\s\S]+?)\\\)/g;

/** Splits a text at its formulas, which are LaTeX between \( and \). A mark without its partner stays a part of the words. */
export function piecesOf(text: string): Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const found of text.matchAll(formula)) {
    if (found.index > from) pieces.push({ kind: "words", text: text.slice(from, found.index) });
    pieces.push({ kind: "formula", text: found[1]!.trim() });
    from = found.index + found[0].length;
  }
  if (from < text.length) pieces.push({ kind: "words", text: text.slice(from) });
  return pieces;
}
