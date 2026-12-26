import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../http/api-error";

const messageSchema = z.object({ VideoLibraryId: z.coerce.string(), VideoGuid: z.uuid() });

/**
 * The company signs the exact bytes with the library's read-only key. A copied message does no harm, because it only
 * makes our server ask the company.
 */
export function readSignedMessage(headers: Headers, body: Buffer, key: string, libraryId: string): string | null {
  const signature = Buffer.from(headers.get("X-BunnyStream-Signature") ?? "", "hex");
  const expected = createHmac("sha256", key).update(body).digest();
  const isKnown = headers.get("X-BunnyStream-Signature-Version") === "v1" && headers.get("X-BunnyStream-Signature-Algorithm") === "hmac-sha256";
  if (!isKnown || signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new ApiError("ACTION_FORBIDDEN");
  const message = messageSchema.parse(JSON.parse(body.toString("utf8")));
  return message.VideoLibraryId === libraryId ? message.VideoGuid : null;
}
