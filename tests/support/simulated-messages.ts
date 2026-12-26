import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Message } from "../../src/server/messages/messages";

/**
 * Reads the emails and SMS that a test server wrote instead of sending, oldest first.
 * Give it the server's `SIMULATED_MESSAGES_DIR`.
 */
export function readSimulatedMessages(directory: string, to?: string): Message[] {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return []; // The server makes the folder with its first message.
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")) as Message)
    .filter((message) => to === undefined || message.to === to);
}

/** Waits for the newest code sent to an email or phone. Some codes are sent just after the reply. */
export async function waitForCode(directory: string, to: string, { after = 0 } = {}): Promise<string> {
  for (let tries = 0; tries < 100; tries++) {
    const codes = readSimulatedMessages(directory, to).flatMap((message) => ("code" in message ? [message.code] : []));
    // `after` is how many codes that address had already received.
    if (codes.length > after) return codes.at(-1)!;
    await wait(100);
  }
  throw new Error("No code arrived");
}
