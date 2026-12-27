import "server-only";
import { readEnv } from "../env";

/** Looks for harmful files, behind one small interface. Anything it throws means that nobody knows, so the file waits. */
export interface FileChecker {
  isHarmful(content: ReadableStream<Uint8Array>): Promise<boolean>;
}

/** The checker this server uses, or null. No real one is connected yet, so production has none and takes no files. */
export function fileChecker(): FileChecker | null {
  return readEnv(process.env).APP_ENV === "production" ? null : simulatedChecker();
}

/** The standard text for trying a checker. It is harmless. It is in two parts here, so that this file does not hold it. */
const testText = Buffer.from(["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join(""));

/** A made-up checker, for every site but the real one. It finds the test text and nothing else. */
export function simulatedChecker(): FileChecker {
  if (readEnv(process.env).APP_ENV === "production") throw new Error("The made-up file checker never runs in production");
  return {
    async isHarmful(content) {
      let end = Buffer.alloc(0);
      let found = false;
      for await (const chunk of content) {
        // The text can start in one chunk and end in the next.
        const seen = Buffer.concat([end, chunk]);
        found ||= seen.includes(testText);
        end = seen.subarray(Math.max(0, seen.length - testText.length + 1));
      }
      return found;
    },
  };
}
