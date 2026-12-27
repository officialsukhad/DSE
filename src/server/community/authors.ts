import "server-only";
import { createCipheriv, createDecipheriv } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../http/api-error";
import { keyed } from "../keyed";

/**
 * The mark of an author, which is another one for each reader. Two readers cannot compare theirs, and nobody can tell
 * whose account it is. One block and a key for each reader, so the same author always has the same mark for them.
 */
const secretOf = (readerId: string) => Buffer.from(keyed("communityAuthor", readerId), "hex");
const nothing = Buffer.alloc(16);

export function markOf(readerId: string, authorId: string): string {
  const cipher = createCipheriv("aes-256-cbc", secretOf(readerId), nothing).setAutoPadding(false);
  return Buffer.concat([cipher.update(Buffer.from(authorId.replaceAll("-", ""), "hex")), cipher.final()]).toString("base64url");
}

export function authorOf(readerId: string, mark: string): string {
  const bytes = Buffer.from(mark, "base64url");
  if (bytes.length !== 16 || bytes.toString("base64url") !== mark) throw new ApiError("NOT_FOUND");
  const decipher = createDecipheriv("aes-256-cbc", secretOf(readerId), nothing).setAutoPadding(false);
  const digits = Buffer.concat([decipher.update(bytes), decipher.final()]).toString("hex");
  const id = z.uuid().safeParse(digits.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"));
  if (!id.success) throw new ApiError("NOT_FOUND");
  return id.data;
}
