import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";

const slotSeconds = 30;

/** A secret of its own, so that changing the one for sessions does not lock staff out. */
function secretFor(use: "encrypt" | "backupCode"): Buffer {
  const { SECOND_STEP_SECRET } = readEnv(process.env);
  if (!SECOND_STEP_SECRET) throw new ApiError("PROVIDER_UNAVAILABLE");
  return Buffer.from(hkdfSync("sha256", SECOND_STEP_SECRET, "", `dse second step: ${use}`, 32));
}

/** A new key for an authenticator app, in the letters that apps accept. */
export const newKey = () => new Secret({ size: 20 }).base32;

/** The key works only for this person, so a row copied to another account opens nothing. */
export function encryptKey(key: string, personId: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretFor("encrypt"), nonce).setAAD(Buffer.from(personId));
  const text = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), text]).toString("base64");
}

export function decryptKey(encrypted: string, personId: string): string {
  const bytes = Buffer.from(encrypted, "base64");
  const decipher = createDecipheriv("aes-256-gcm", secretFor("encrypt"), bytes.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(personId))
    .setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

/**
 * The time slot a code belongs to, or null if it is wrong. It allows for a clock that is one slot out.
 * Save the slot and refuse it next time, or a code could be used twice.
 */
export function timeSlotOf(code: string, key: string): number | null {
  const now = Date.now();
  const authenticator = new TOTP({ secret: Secret.fromBase32(key), algorithm: "SHA1", digits: 6, period: slotSeconds });
  const difference = authenticator.validate({ token: code, timestamp: now, window: 1 });
  return difference === null ? null : Math.floor(now / 1000 / slotSeconds) + difference;
}

/** Leaves out I, L, O and U, which are easy to misread. */
const letters = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Such as `4K7QX-M2ZP9`. */
export function newBackupCodes(): string[] {
  const code = () => Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join("");
  return Array.from({ length: 10 }, () => code().replace(/^.{5}/, "$&-"));
}

/** Spaces, capitals and the dash do not matter, and a misread letter is put right. */
export function hashBackupCode(code: string, personId: string): string {
  const settled = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return createHmac("sha256", secretFor("backupCode")).update(JSON.stringify([personId, settled])).digest("hex");
}
