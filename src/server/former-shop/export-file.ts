import "server-only";
import { maximumMigrationOrders, optionalShopifyColumns, shopifyOrderColumns } from "../../contracts/migration";
import { toOrder, type ReadOrder } from "./order";

type Column = (typeof shopifyOrderColumns)[number] | (typeof optionalShopifyColumns)[number];
export type PlacedOrder = ReadOrder & { readonly position: number; readonly rows: readonly number[] };

/** Why a file cannot be read, for our own log. */
export type FileProblem = "missingColumn" | "notUtf8" | "notCsv" | "tooManyOrders" | "empty";
export class UnreadableFile extends Error {
  constructor(readonly problem: FileProblem) {
    super("The export cannot be read");
    this.name = "UnreadableFile";
  }
}

/** As many as the agreement lets an order name. */
const mostRows = 100;
/** Far longer than any cell that we read. What is longer is an unclosed quote, or no export. */
const longestCell = 100_000;

/**
 * Reads the shop's own export of orders, piece by piece, so that the whole file is never in memory. Only the columns of
 * the agreement leave this function: every other cell is dropped as it goes by.
 */
export async function* readExport(source: ReadableStream<Uint8Array>): AsyncGenerator<PlacedOrder> {
  let places: ReadonlyMap<number, Column> | null = null;
  let width = 0;
  let open: { row: number; cells: Map<Column, string> }[] = [];
  let position = 0;
  let row = 0;

  const end = (): PlacedOrder => {
    position += 1;
    if (position > maximumMigrationOrders) throw new UnreadableFile("tooManyOrders");
    const order = { ...toPlaced(open), position };
    open = [];
    return order;
  };

  for await (const cells of readRows(source, (place) => !places || places.has(place))) {
    row += 1;
    if (cells.length === 1 && cells[0] === "") continue;
    if (!places) {
      places = placesOf(cells);
      width = cells.length;
      continue;
    }
    if (cells.length !== width) throw new UnreadableFile("notCsv");
    const found = new Map([...places].map(([place, column]) => [column, cells[place]!.trim()]));
    const isMore = open[0] && found.get("Name") === open[0].cells.get("Name") && ["", open[0].cells.get("Id")].includes(found.get("Id") ?? "") && (found.get("Financial Status") === "" || found.get("Total") === "");
    if (open.length > 0 && !isMore) yield end();
    open.push({ row, cells: found });
  }
  if (!places) throw new UnreadableFile("empty");
  if (open.length > 0) yield end();
}

function placesOf(header: readonly string[]): ReadonlyMap<number, Column> {
  const wanted: readonly string[] = [...shopifyOrderColumns, ...optionalShopifyColumns];
  const places = new Map<number, Column>();
  header.forEach((name, place) => {
    if (!wanted.includes(name.trim())) return;
    // Nobody knows which of two is meant.
    if ([...places.values()].includes(name.trim() as Column)) throw new UnreadableFile("notCsv");
    places.set(place, name.trim() as Column);
  });
  if (shopifyOrderColumns.some((column) => ![...places.values()].includes(column))) throw new UnreadableFile("missingColumn");
  return places;
}

/** The first row has the amounts. A row without a product is for a second payment. */
function toPlaced(rows: readonly { readonly row: number; readonly cells: ReadonlyMap<Column, string> }[]): ReadOrder & { rows: number[] } {
  const first = (column: Column) => rows[0]!.cells.get(column) ?? "";
  const order = toOrder({
    id: first("Id"),
    number: first("Name"),
    paidAt: toIsoTime(first("Paid at")),
    state: first("Financial Status"),
    isCancelled: first("Cancelled at") !== "",
    isTest: false, // The export does not say it.
    currency: first("Currency"),
    total: first("Total"),
    refunded: first("Refunded Amount"),
    products: rows.filter(({ cells }) => cells.get("Lineitem name") !== "").map(({ cells }) => ({ name: cells.get("Lineitem name")!, sku: cells.get("Lineitem sku")!, quantity: /^\d{1,9}$/.test(cells.get("Lineitem quantity")!) ? Number(cells.get("Lineitem quantity")) : NaN })),
    isCut: false,
    email: first("Email"),
    hasNote: rows.some(({ cells }) => (cells.get("Notes") ?? "") !== ""),
  });
  return { ...order, rows: rows.slice(0, mostRows).map(({ row }) => row) };
}

/** `2026-01-05 14:03:22 +0800`. Without its difference from UTC nobody knows which moment it was, so that is no time. */
function toIsoTime(text: string): string {
  const found = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d) ?([+-]\d\d):?(\d\d)$/.exec(text);
  return found ? `${found[1]}T${found[2]}${found[3]}:${found[4]}` : text && "not a time";
}

/** CSV in UTF-8 as RFC 4180 describes it. A cell that is not wanted comes back empty. */
async function* readRows(source: ReadableStream<Uint8Array>, isWanted: (place: number) => boolean): AsyncGenerator<string[]> {
  // It drops the mark that Excel puts first.
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let cells: string[] = [];
  let cell = "";
  let length = 0;
  let state: "start" | "plain" | "quoted" | "quoteInQuoted" | "afterReturn" = "start";

  const add = (sign: string) => {
    length += 1;
    if (length > longestCell) throw new UnreadableFile("notCsv");
    if (isWanted(cells.length)) cell += sign;
  };
  const endCell = () => {
    cells.push(cell);
    cell = "";
    length = 0;
    state = "start";
  };
  function* take(text: string): Generator<string[]> {
    for (const sign of text) {
      // Postgres cannot keep this one, and no text has it.
      if (sign === "\0") throw new UnreadableFile("notCsv");
      if (state === "afterReturn") {
        state = "start";
        if (sign === "\n") continue;
      }
      if (state === "quoted") {
        if (sign === '"') state = "quoteInQuoted";
        else add(sign);
      } else if (state === "quoteInQuoted" && sign === '"') {
        add(sign);
        state = "quoted";
      } else if (sign === ",") endCell();
      else if (sign === "\n" || sign === "\r") {
        endCell();
        yield cells;
        cells = [];
        if (sign === "\r") state = "afterReturn";
      } else if (state === "quoteInQuoted" || (sign === '"' && state === "plain")) throw new UnreadableFile("notCsv");
      else if (sign === '"') state = "quoted";
      else {
        state = "plain";
        add(sign);
      }
    }
  }
  const decode = (bytes?: Uint8Array) => {
    try {
      return bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode();
    } catch {
      throw new UnreadableFile("notUtf8");
    }
  };
  for await (const bytes of source) yield* take(decode(bytes));
  yield* take(decode());
  if ((state as string) === "quoted") throw new UnreadableFile("notCsv");
  if (cells.length > 0 || (state as string) === "plain" || (state as string) === "quoteInQuoted") {
    endCell();
    yield cells;
  }
}
