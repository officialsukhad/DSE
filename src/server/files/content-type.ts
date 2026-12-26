import "server-only";
import { readAll, type FileStorage, type Place } from "./storage";

const startsWith = (bytes: Buffer, ...signs: number[]) => signs.every((sign, i) => bytes[i] === sign);
const ascii = (bytes: Buffer, from: number, to: number) => bytes.subarray(from, to).toString("latin1");

/** How each type begins. A name or a type that the browser sent proves nothing. */
const beginnings: Record<string, (bytes: Buffer) => boolean> = {
  "application/pdf": (bytes) => ascii(bytes, 0, 5) === "%PDF-",
  "image/jpeg": (bytes) => startsWith(bytes, 0xff, 0xd8, 0xff),
  "image/png": (bytes) => startsWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  "image/webp": (bytes) => ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP",
};

/** What is wrong with the content of a file that says it is of this type, or null. */
export async function contentProblem(
  storage: FileStorage,
  place: Place,
  { type, bytes }: { readonly type: string; readonly bytes: number },
): Promise<"wrongType" | "unreadable" | null> {
  if (type === "text/csv") return isText(await readAll(await storage.read(place))) ? null : "wrongType";
  const start = await readAll(await storage.read(place, { from: 0, to: Math.min(bytes, 16) - 1 }));
  if (!beginnings[type]?.(start)) return "wrongType";
  if (type !== "application/pdf") return null;
  // A document that broke off has no end.
  const end = await readAll(await storage.read(place, { from: Math.max(0, bytes - 2048), to: bytes - 1 }));
  return end.includes("%%EOF") ? null : "unreadable";
}

/** Valid UTF-8 without control characters. The import reads the table itself. */
function isText(bytes: Buffer): boolean {
  try {
    return !/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return false;
  }
}
