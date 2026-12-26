import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { Device, devicesResponseSchema } from "../../contracts/account";
import { signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { keyed } from "../keyed";
import { isUuid } from "./codes";
import { longestSession, staffSession, type Session } from "./session";

/** The browsers that are signed in, last used first. */
export async function listDevices(
  { id: current, personId }: Session,
  { cursor, limit }: z.infer<typeof pageQuerySchema>,
): Promise<z.infer<typeof devicesResponseSchema>> {
  const now = Date.now();
  const after = cursor === undefined ? null : readCursor(cursor);
  const rows = await signInDatabase()
    .selectFrom("identity.sessions")
    .select(["id", "userAgent", "lastUsedAt"])
    .where("userId", "=", personId)
    // The rules that end a session at its next use.
    .where("expiresAt", ">", new Date(now))
    .where("createdAt", ">", new Date(now - longestSession))
    .where((session) =>
      session.or([
        session("secondStepConfirmedAt", "is", null),
        session.and([
          session("createdAt", ">", new Date(now - staffSession.longest)),
          session("lastUsedAt", ">", new Date(now - staffSession.idle)),
        ]),
      ]),
    )
    .$if(after !== null, (query) =>
      query.where((session) =>
        session.or([
          session("lastUsedAt", "<", after!.lastUsedAt),
          session.and([session("lastUsedAt", "=", after!.lastUsedAt), session("id", ">", after!.id)]),
        ]),
      ),
    )
    .orderBy("lastUsedAt", "desc")
    .orderBy("id")
    .limit(limit + 1)
    .execute();
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ id, userAgent, lastUsedAt }): Device => ({
      id: deviceId(id, personId),
      ...describeBrowser(userAgent ?? ""),
      lastUsedAt: lastUsedAt.toISOString(),
      current: id === current,
    })),
    nextCursor: rows.length > limit && last ? writeCursor(last) : null,
  };
}

/**
 * A device's identifier shows whose it is, even after it is gone. So signing it out twice is fine,
 * and another person's looks like one that never existed.
 */
const deviceId = (sessionId: string, personId: string) => `${sessionId}.${keyed("device", sessionId, personId).slice(0, 32)}`;

/** Ends one session. Returns true if it was this one. */
export async function signOutDevice({ id: current, personId }: Session, device: string): Promise<boolean> {
  const [sessionId = ""] = device.split(".");
  if (!isUuid(sessionId) || !isSame(device, deviceId(sessionId, personId))) throw new ApiError("NOT_FOUND");
  await signInDatabase()
    .deleteFrom("identity.sessions")
    .where("id", "=", sessionId)
    .where("userId", "=", personId)
    .execute();
  return sessionId === current;
}

export async function signOutOthers({ id, personId }: Session): Promise<void> {
  await signInDatabase()
    .deleteFrom("identity.sessions")
    .where("userId", "=", personId)
    .where("id", "!=", id)
    .execute();
}

function isSame(one: string, other: string): boolean {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.length === b.length && timingSafeEqual(a, b);
}

const writeCursor = ({ lastUsedAt, id }: { lastUsedAt: Date; id: string }) => `${lastUsedAt.getTime()}.${id}`;

function readCursor(cursor: string): { lastUsedAt: Date; id: string } {
  const [time = "", id = ""] = cursor.split(".");
  if (!/^\d{1,15}$/.test(time) || !isUuid(id)) {
    throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "cursor", code: "INVALID_FORMAT" }] });
  }
  return { lastUsedAt: new Date(Number(time)), id };
}

// The order matters: most browsers also name the ones they copy.
const browsers = [
  [/\bEdg(e|A|iOS)?\//, "Microsoft Edge"],
  [/\b(OPR|Opera)\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS)\//, "Chrome"],
  [/\bVersion\/[\d.]+.* Safari\//, "Safari"],
] as const;
const systems = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bWindows\b/, "Windows"],
  // An iPad also says this by default.
  [/\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
] as const;

/** Enough for a person to recognise their own browser. Null for one we do not know. */
export function describeBrowser(userAgent: string): Pick<Device, "browser" | "system"> {
  const find = (names: readonly (readonly [RegExp, string])[]) => names.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
  return { browser: find(browsers), system: find(systems) };
}
