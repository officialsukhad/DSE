import "server-only";

export interface CsvRow {
  /** Where it starts in the file, from 1. A cell in quotes may have several lines. */
  readonly line: number;
  readonly cells: string[];
}

/** Reads a CSV in UTF-8 as RFC 4180 describes it. Null if it is not one. Empty lines are left out. */
export function readCsv(bytes: Uint8Array): CsvRow[] | null {
  let text: string;
  try {
    // It drops the mark that Excel puts first.
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  // Postgres cannot keep this one, and no text has it.
  if (text.includes("\0")) return null;
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let line = 1;
  let start = 1;
  // One cell with what ends it: a comma, a line, or the end of the file.
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  while (cell.lastIndex < text.length || cells.length > 0) {
    const found = cell.exec(text);
    if (!found) return null;
    const [, quoted, plain = "", end] = found;
    const value = quoted?.replaceAll('""', '"') ?? plain;
    cells.push(value);
    line += quoted?.match(/\r\n|\n|\r/g)?.length ?? 0;
    if (end === ",") continue;
    if (cells.length > 1 || value !== "") rows.push({ line: start, cells });
    line += 1;
    start = line;
    cells = [];
  }
  return rows;
}
