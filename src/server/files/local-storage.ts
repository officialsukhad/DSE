import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isLocalEnvironment, readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { uploadSeconds, type FileStorage, type Place } from "./storage";

/**
 * A folder in place of the real storage, for development and tests. It proves nothing about Cloudflare R2.
 * The browser sends the bytes to our own site, which `receiveLocally` writes down.
 */
export function localStorage(folder: string, origin: string): FileStorage {
  refuseLiveSites();
  const pathOf = (place: Place) => localPath(folder, place);
  return {
    uploadTo: (place, { type }) => ({
      kind: "put",
      // Only a place for a new file has an address here: `incoming/` and the file's identifier.
      url: `${origin}/api/v1/files/${place.split("/")[1]}/bytes`,
      headers: { "Content-Type": type },
      expiresAt: new Date(Date.now() + uploadSeconds * 1000).toISOString(),
    }),
    async sizeOf(place) {
      try {
        return (await stat(pathOf(place))).size;
      } catch (error) {
        if ((error as { code?: unknown }).code === "ENOENT") return null;
        throw error;
      }
    },
    async copy(from, to) {
      await mkdir(dirname(pathOf(to)), { recursive: true });
      await copyFile(pathOf(from), pathOf(to));
    },
    async write(place, bytes) {
      await mkdir(dirname(pathOf(place)), { recursive: true });
      await writeFile(pathOf(place), bytes);
    },
    async read(place, range) {
      const path = pathOf(place);
      await stat(path);
      return Readable.toWeb(createReadStream(path, range && { start: range.from, end: range.to })) as ReadableStream<Uint8Array>;
    },
    remove: (place) => rm(pathOf(place), { force: true }),
  };
}

/** Writes down what a browser sends, at most `maximumBytes`. A file that broke off leaves nothing behind. */
export async function receiveLocally(place: Place, body: ReadableStream<Uint8Array> | null, maximumBytes: number): Promise<void> {
  refuseLiveSites();
  const { LOCAL_FILES_DIR } = readEnv(process.env);
  if (!LOCAL_FILES_DIR) throw new ApiError("FEATURE_UNAVAILABLE");
  const path = localPath(LOCAL_FILES_DIR, place);
  await mkdir(dirname(path), { recursive: true });
  const unfinished = `${path}.${crypto.randomUUID()}`;
  let bytes = 0;
  async function* counted() {
    for await (const chunk of body ?? []) {
      bytes += chunk.byteLength;
      if (bytes > maximumBytes) throw new ApiError("PAYLOAD_TOO_LARGE");
      yield chunk;
    }
  }
  const written = createWriteStream(unfinished);
  try {
    await pipeline(counted, written);
    await rename(unfinished, path);
  } catch (error) {
    // Windows removes no file that is still open.
    if (!written.closed) await new Promise<void>((resolve) => written.once("close", resolve));
    await rm(unfinished, { force: true });
    throw error;
  }
}

function localPath(folder: string, place: Place): string {
  if (!/^(incoming|kept|videos|copies)\/[0-9a-f-]{36}$/.test(place)) throw new Error("Not a place for a file");
  return join(/* turbopackIgnore: true */ folder, place);
}

/** Anyone who can read that folder can read every student's work. */
function refuseLiveSites(): void {
  if (!isLocalEnvironment(readEnv(process.env).APP_ENV)) throw new Error("The local file folder never runs on a live site");
}
