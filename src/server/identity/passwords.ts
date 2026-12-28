import "server-only";
import { createHash } from "node:crypto";
import { Algorithm, hash, verify, type Options } from "@node-rs/argon2";
import { isLocalEnvironment, readEnv } from "../env";
import { log } from "../log";
import { traced } from "../tracing";

/**
 * One of OWASP's equal minimum settings for Argon2id, read on 26 December 2026 at
 * https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
 * After raising one, each password is hashed again at its owner's next sign-in.
 */
const settings = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const options: Options = {
  ...settings,
  // `Algorithm` is a const enum, which this build cannot read. 2 is Argon2id.
  algorithm: 2 satisfies Algorithm.Argon2id,
};
const currentPrefix = `$argon2id$v=19$m=${settings.memoryCost},t=${settings.timeCost},p=${settings.parallelism}$`;

/** Devices write the same accented letter in different ways. */
const settled = (password: string) => password.normalize("NFC");

/** The package works on Node's shared threads and not on the main one, so other requests go on. */
export function hashPassword(password: string): Promise<string> {
  return traced("identity.hashPassword", () => hash(settled(password), options));
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return traced("identity.verifyPassword", async () => {
    // The package would also accept weaker kinds of hash.
    if (!passwordHash.startsWith("$argon2id$")) throw new Error("The stored password hash cannot be read");
    return verify(passwordHash, settled(password));
  });
}

export function usesCurrentSettings(passwordHash: string): boolean {
  return passwordHash.startsWith(currentPrefix);
}

const rows = ["1234567890", "0987654321", "abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm", "1qaz2wsx3edc4rfv5tgb6yhn7ujm"];
const famous = ["correcthorsebatterystaple", "thequickbrownfox", "thisismypassword", "thisisapassword", "ihavenopassword", "administrator123"];

/** Whether to refuse a new password. Tests and development never call an outside service. */
export async function isTooCommon(password: string, email: string): Promise<boolean> {
  return isPredictable(password, email) || (!isLocalEnvironment(readEnv(process.env).APP_ENV) && (await hasLeaked(password)));
}

/** Catches the obvious choices without asking anyone: repeats, keyboard rows, well-known phrases and the person's own email. */
export function isPredictable(password: string, email: string): boolean {
  const text = settled(password).toLowerCase();
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
  // A text made of repeats, such as "passwordpassword", appears again inside its own double.
  const repeats = (text + text).indexOf(text, 1) <= text.length / 2;
  return (
    repeats ||
    letters === "" ||
    rows.some((row) => row.repeat(20).includes(letters)) ||
    famous.some((phrase) => letters.startsWith(phrase) && letters.length <= phrase.length + 4) ||
    text === email.toLowerCase()
  );
}

/**
 * Asks Have I Been Pwned whether a password has leaked. It receives five characters of a hash, never the password,
 * and `Add-Padding` hides how many matches there were. If it does not answer in time, the password is accepted.
 */
export async function hasLeaked(password: string): Promise<boolean> {
  const digest = createHash("sha1").update(settled(password)).digest("hex").toUpperCase();
  try {
    return await traced("identity.checkLeaks", async () => {
      const response = await fetch(`https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`, {
        headers: { "Add-Padding": "true", "User-Agent": "password-check" },
        signal: AbortSignal.timeout(1000),
        cache: "no-store",
      });
      if (!response.ok) throw new Error("The leak check refused the request");
      const lines = (await response.text()).split("\r\n");
      // Padding has a count of 0.
      return lines.some((line) => line.startsWith(`${digest.slice(5)}:`) && !line.endsWith(":0"));
    });
  } catch (error) {
    log("warn", "identity.leakCheckFailed", {}, error);
    return false;
  }
}
