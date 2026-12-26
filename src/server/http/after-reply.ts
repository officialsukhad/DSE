import "server-only";
import { after } from "next/server";
import { log } from "../log";

/** Runs work once the reply has gone, so that nobody can learn anything from how long it took. */
export function afterReply(event: `${string}.${string}`, work: () => Promise<void>): void {
  after(async () => {
    try {
      await work();
    } catch (error) {
      log("error", event, {}, error);
    }
  });
}
