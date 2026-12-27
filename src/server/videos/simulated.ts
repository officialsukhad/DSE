import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { contentResponse } from "../files/files";
import { localStorage, receiveLocally } from "../files/local-storage";
import { readAll, uploadSeconds, type Place } from "../files/storage";
import { isLocalEnvironment, readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { keyed } from "../keyed";
import type { VideoCompany } from "./company";
import { readSignedMessage } from "./message";

/** What the made-up company calls its only library. */
export const simulatedLibrary = "1";
const megabyte = 1024 * 1024;
const placeOf = (reference: string): Place => `videos/${reference}`;
const signatureOf = (reference: string, expires: string) => createHmac("sha256", keyed("simulatedVideos")).update(`${reference}.${expires}`).digest();

/**
 * A made-up video company, for development and tests. It keeps the file in `LOCAL_FILES_DIR`, calls it ready when asked,
 * and plays it from this site. It proves nothing about a real company.
 */
export function simulatedVideos(): VideoCompany {
  const storage = localVideos();
  return {
    name: "simulated",
    create: () => Promise.resolve(randomUUID()),
    uploadTo: ({ videoId, type }) => ({
      kind: "put",
      url: `${readEnv(process.env).APP_ORIGIN}/api/v1/videos/${videoId}/bytes`,
      headers: { "Content-Type": type },
      expiresAt: new Date(Date.now() + uploadSeconds * 1000).toISOString(),
    }),
    async find(reference) {
      const bytes = await storage.sizeOf(placeOf(reference));
      if (!bytes) return { state: "waiting", seconds: null };
      const parts = [
        { from: 0, to: Math.min(bytes, 4 * megabyte) - 1 },
        { from: Math.max(0, bytes - 4 * megabyte), to: bytes - 1 },
      ];
      for (const part of parts) {
        const seconds = secondsIn(await readAll(await storage.read(placeOf(reference), part)));
        if (seconds) return { state: "ready", seconds };
      }
      // It cannot measure other files, so it makes up a length.
      return { state: "ready", seconds: 60 };
    },
    remove: (reference) => storage.remove(placeOf(reference)),
    player(reference, endsAt) {
      const expires = String(Math.floor(endsAt.getTime() / 1000));
      return { kind: "simulated", src: `/api/v1/simulated-videos/${reference}?token=${signatureOf(reference, expires).toString("hex")}&expires=${expires}` };
    },
    setCaptions: () => Promise.resolve(),
    readMessage: (headers, body) => readSignedMessage(headers, body, keyed("simulatedVideoMessages"), simulatedLibrary),
  };
}

function localVideos() {
  const { APP_ENV, APP_ORIGIN, LOCAL_FILES_DIR } = readEnv(process.env);
  if (!isLocalEnvironment(APP_ENV)) throw new Error("The made-up video service never runs on a live site");
  if (!LOCAL_FILES_DIR) throw new ApiError("FEATURE_UNAVAILABLE");
  return localStorage(LOCAL_FILES_DIR, APP_ORIGIN);
}

/** The length that an MP4 file says it has, from its movie header. */
function secondsIn(bytes: Buffer): number | null {
  const at = bytes.indexOf("mvhd");
  if (at === -1 || at + 36 > bytes.length) return null;
  const isLong = bytes[at + 4] === 1;
  const [scale, length] = isLong
    ? [bytes.readUInt32BE(at + 24), Number(bytes.readBigUInt64BE(at + 28))]
    : [bytes.readUInt32BE(at + 16), bytes.readUInt32BE(at + 20)];
  return scale > 0 && length > 0 ? Math.ceil(length / scale) : null;
}

export const receiveSimulatedVideo = (reference: string, body: ReadableStream<Uint8Array> | null, maximumBytes: number) =>
  receiveLocally(placeOf(reference), body, maximumBytes);

/** Plays a video, as the company's own address would: for whoever has it, until it ends. */
export async function playSimulatedVideo(reference: string, request: Request): Promise<Response> {
  const storage = localVideos();
  const { searchParams } = new URL(request.url);
  const expires = searchParams.get("expires") ?? "";
  const token = Buffer.from(searchParams.get("token") ?? "", "hex");
  const expected = signatureOf(reference, expires);
  if (token.length !== expected.length || !timingSafeEqual(token, expected) || !(Number(expires) * 1000 > Date.now())) throw new ApiError("NOT_FOUND");
  const bytes = await storage.sizeOf(placeOf(reference));
  if (!bytes) throw new ApiError("NOT_FOUND");
  const start = await readAll(await storage.read(placeOf(reference), { from: 0, to: Math.min(bytes, 4) - 1 }));
  const headers = new Headers({
    "Content-Type": start.toString("hex") === "1a45dfa3" ? "video/webm" : "video/mp4",
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  return contentResponse(storage, placeOf(reference), bytes, headers, request);
}
