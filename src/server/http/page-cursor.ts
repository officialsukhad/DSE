import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiError } from "./api-error";

/** Where a page of a list ended: the value it is sorted by, then the identifier, which settles ties. */
export interface Position {
  readonly value: number;
  readonly id: string;
}

/** Anyone can write a cursor by hand, so the value has to be one that the database can compare: a count, or a time after the year 68. */
const valueSchema = z.int().min(-6e13).max(8.64e15);
const cursorSchema = z.tuple([valueSchema, z.uuid(), z.string()]);

/**
 * The cursors of one list. `filters` is everything that decides what is in it and in which order.
 * A cursor used with other filters is refused, because its place means nothing there.
 */
export function pageCursors(...filters: readonly unknown[]) {
  const mark = createHash("sha256").update(JSON.stringify(filters)).digest("base64url").slice(0, 12);
  return {
    read(cursor: string | undefined): Position | null {
      if (cursor === undefined) return null;
      const result = cursorSchema.safeParse(parse(cursor));
      if (result.success && result.data[2] === mark) return { value: result.data[0], id: result.data[1] };
      throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "cursor", code: "INVALID_FORMAT" }] });
    },
    /** Turns one row more than was asked for into a page. */
    page<Row, Item>(rows: readonly Row[], limit: number, position: (row: Row) => Position, item: (row: Row) => Item) {
      const shown = rows.slice(0, limit);
      const last = shown.at(-1);
      const hasMore = rows.length > limit && last !== undefined;
      return { items: shown.map(item), nextCursor: hasMore ? write(position(last), mark) : null };
    },
  };
}

const write = ({ value, id }: Position, mark: string) => Buffer.from(JSON.stringify([value, id, mark])).toString("base64url");

function parse(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}
