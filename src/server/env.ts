import "server-only";
import { z } from "zod";

const environments = ["development", "test", "preview", "staging", "production"] as const;
type Environment = (typeof environments)[number];

const localHosts = ["localhost", "127.0.0.1", "[::1]"];

/** An unused setting is blank in a copy of .env.example. */
const optional = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const schema = z
  .object({
    APP_ENV: z.enum(environments),
    APP_ORIGIN: z.string().refine(isOrigin, {
      error: "must be an origin such as https://example.com",
      abort: true, // The check below needs a readable address.
    }),
    DATABASE_URL: optional(
      z.string().refine(isRequestRoleUrl, {
        error: "must look like postgres://dse_request:password@host:5432/database, with nothing after the name",
        abort: true,
      }),
    ),
    OTEL_EXPORTER_OTLP_ENDPOINT: optional(
      z.string().refine(isTraceAddress, { error: "must be an https address, or http on this computer" }),
    ),
    RELEASE_SHA: optional(z.string().regex(/^[0-9a-f]{7,40}$/, { error: "must be a Git commit" })),
  })
  .superRefine(({ APP_ENV, APP_ORIGIN, DATABASE_URL }, context) => {
    const { hostname, protocol } = new URL(APP_ORIGIN);
    const isLocalhost = hostname === "localhost";
    const expected = isLocalEnvironment(APP_ENV)
      ? isLocalhost
      : !isLocalhost && protocol === "https:";
    if (!expected) {
      context.addIssue({
        code: "custom",
        path: ["APP_ORIGIN"],
        message: "does not suit APP_ENV: use localhost for development and test, https elsewhere",
      });
    }
    if (DATABASE_URL && localHosts.includes(new URL(DATABASE_URL).hostname) !== isLocalEnvironment(APP_ENV)) {
      context.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "does not suit APP_ENV: use a database on this computer for development and test only",
      });
    }
    if (!DATABASE_URL && (APP_ENV === "staging" || APP_ENV === "production")) {
      context.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "is missing" });
    }
  });

export type Env = z.infer<typeof schema>;

export function isLocalEnvironment(environment: Environment): boolean {
  return environment === "development" || environment === "test";
}

/** The web app must never hold the migration or administrator login. A pooler adds `.project` to the role. */
function isRequestRoleUrl(value: string): boolean {
  const url = URL.parse(value);
  return (
    url !== null &&
    /^postgres(ql)?:$/.test(url.protocol) &&
    /^dse_request(\.\w+)?$/.test(url.username) &&
    url.password !== "" &&
    /^\/\w+$/.test(url.pathname) &&
    // Options here could switch off the encryption check.
    url.search === "" &&
    url.hash === ""
  );
}

function isTraceAddress(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && (url.protocol === "https:" || (url.protocol === "http:" && localHosts.includes(url.hostname)));
}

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
