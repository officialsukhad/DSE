import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { CompanyRefused } from "../companies/guarded";
import { traced } from "../tracing";
import type { VideoCompany, VideoReport } from "./company";
import { readSignedMessage } from "./message";
import { toVtt } from "./vtt";

/** The settings of one library at Bunny Stream. None of these keys may leave the server. */
export interface BunnySettings {
  readonly libraryId: string;
  /** Changes videos, and signs uploads. */
  readonly apiKey: string;
  /** Signs the company's messages. */
  readonly readKey: string;
  /** Signs the addresses of the player. */
  readonly tokenKey: string;
}

/** A large file on a slow connection takes hours, and an address that ended cannot go on. */
const uploadSeconds = 24 * 60 * 60;
const labels = { en: "English", "zh-HK": "繁體中文" } as const;

const createdSchema = z.object({ guid: z.uuid() });
const foundSchema = z.object({ status: z.int(), length: z.number() });

const sha256 = (...parts: string[]) => createHash("sha256").update(parts.join("")).digest("hex");
const base64 = (text: string) => Buffer.from(text).toString("base64");
const unixTime = (time: Date) => String(Math.floor(time.getTime() / 1000));

/** The numbers are from "Get Video" in the company's documentation, read on 26 December 2026. */
function toReport({ status, length }: z.infer<typeof foundSchema>): VideoReport {
  if (status === 0) return { state: "waiting", seconds: null };
  if (status === 5 || status === 6) return { state: "failed", seconds: null };
  if (status === 4 && length > 0) return { state: "ready", seconds: Math.ceil(length) };
  return { state: "processing", seconds: null };
}

/** Bunny Stream. It has never been tried with a real account. */
export function bunnyStream({ libraryId, apiKey, readKey, tokenKey }: BunnySettings): VideoCompany {
  async function send(method: string, path: string, body?: object): Promise<Response> {
    const response = await fetch(`https://video.bunnycdn.com/library/${libraryId}/videos${path}`, {
      method,
      headers: { AccessKey: apiKey, Accept: "application/json", ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok && response.status !== 404) {
      const words = "The video company refused a request";
      throw response.status < 500 && response.status !== 429 ? new CompanyRefused(words) : new Error(words);
    }
    return response;
  }
  return {
    name: "bunny",
    create: (videoId) =>
      traced("video.create", async () => createdSchema.parse(await (await send("POST", "", { title: videoId })).json()).guid),
    uploadTo({ videoId, reference, type }) {
      const endsAt = new Date(Date.now() + uploadSeconds * 1000);
      const expires = unixTime(endsAt);
      return {
        kind: "tus",
        endpoint: "https://video.bunnycdn.com/tusupload",
        headers: {
          AuthorizationSignature: sha256(libraryId, apiKey, expires, reference),
          AuthorizationExpire: expires,
          VideoId: reference,
          LibraryId: libraryId,
          "Upload-Metadata": `filetype ${base64(type)},title ${base64(videoId)}`,
        },
        expiresAt: endsAt.toISOString(),
      };
    },
    find: (reference) =>
      traced("video.find", async () => {
        const response = await send("GET", `/${reference}`);
        return response.status === 404 ? null : toReport(foundSchema.parse(await response.json()));
      }),
    remove: (reference) => traced("video.remove", async () => void (await send("DELETE", `/${reference}`))),
    player(reference, endsAt) {
      const expires = unixTime(endsAt);
      const token = sha256(tokenKey, reference, expires);
      return { kind: "bunny", embedUrl: `https://player.mediadelivery.net/embed/${libraryId}/${reference}?token=${token}&expires=${expires}` };
    },
    setCaptions: (reference, language, cues) =>
      traced("video.captions", async () => {
        const path = `/${reference}/captions/${language}`;
        // The company does not say whether a second one replaces the first.
        await send("DELETE", path);
        if (!cues) return;
        const response = await send("POST", path, { label: labels[language], captionsFile: base64(toVtt(cues)) });
        if (!response.ok) throw new CompanyRefused("The video company does not know a video");
      }),
    readMessage: (headers, body) => readSignedMessage(headers, body, readKey, libraryId),
  };
}
