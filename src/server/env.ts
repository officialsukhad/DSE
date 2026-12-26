import "server-only";
import { z } from "zod";

const localEnvironments = ["development", "test"];

const schema = z
  .object({
    APP_ENV: z.enum(["development", "test", "preview", "staging", "production"]),
    APP_ORIGIN: z.string().refine(isOrigin, {
      error: "must be an origin such as https://example.com",
      abort: true, // The check below needs a readable address.
    }),
  })
  .superRefine(({ APP_ENV, APP_ORIGIN }, context) => {
    const { hostname, protocol } = new URL(APP_ORIGIN);
    const isLocalhost = hostname === "localhost";
    const expected = localEnvironments.includes(APP_ENV)
      ? isLocalhost
      : !isLocalhost && protocol === "https:";
    if (!expected) {
      context.addIssue({
        code: "custom",
        path: ["APP_ORIGIN"],
        message: "does not suit APP_ENV: use localhost for development and test, https elsewhere",
      });
    }
  });

export type Env = z.infer<typeof schema>;

function isOrigin(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && /^https?:$/.test(url.protocol) && url.origin === value;
}

/** Throws an error that names each bad setting and never contains its value. */
export function readEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join(".");
    return `- ${name} ${source[name] ? issue.message : "is missing"}`;
  });
  throw new Error(`Invalid server settings. See .env.example.\n${problems.join("\n")}`);
}
