import "server-only";
import { z } from "zod";
import { receiptSchema } from "../contracts/commerce";

const environments = ["development", "test", "preview", "staging", "production"] as const;
type Environment = (typeof environments)[number];

/** How the stand-in for the AI behaves. */
const simulatedAi = ["answers", "fails", "slow", "locked", "commands"] as const;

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
    DATABASE_URL: databaseUrl("dse_request"),
    AUTH_DATABASE_URL: databaseUrl("dse_auth"),
    PAYMENTS_DATABASE_URL: databaseUrl("dse_payments"),
    JOBS_DATABASE_URL: databaseUrl("dse_jobs"),
    AUTH_SECRET: optional(z.string().min(32, { error: "must have at least 32 characters" })),
    SECOND_STEP_SECRET: optional(z.string().min(32, { error: "must have at least 32 characters" })),
    SIMULATED_MESSAGES_DIR: optional(z.string()),
    // A visitor can write anything into the two that are refused here.
    VISITOR_ADDRESS_HEADER: optional(z.string().regex(/^(?!(x-forwarded-for|forwarded)$)[a-z0-9-]{1,60}$/i, { error: "must be the name of a header that the hosting sets itself" })),
    EMAIL_DAILY_LIMIT: optional(z.coerce.number({ error: "must be a number" }).int({ error: "must be a whole number" }).min(0, { error: "must be 0 or more" })),
    REGISTRATION_OPEN: optional(
      z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true"),
    ),
    OTEL_EXPORTER_OTLP_ENDPOINT: optional(
      z.string().refine(isServiceAddress, { error: "must be an https address, or http on this computer" }),
    ),
    UPSTASH_REDIS_REST_URL: optional(z.string().refine(isServiceAddress, { error: "must be an https address, or http on this computer" })),
    UPSTASH_REDIS_REST_TOKEN: optional(z.string().regex(/^[\x21-\x7e]+$/, { error: "must have no spaces" })),
    QSTASH_URL: optional(z.string().refine(isServiceAddress, { error: "must be an https address, or http on this computer" })),
    QSTASH_TOKEN: optional(z.string().regex(/^[\x21-\x7e]+$/, { error: "must have no spaces" })),
    QSTASH_CURRENT_SIGNING_KEY: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    QSTASH_NEXT_SIGNING_KEY: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    LOCAL_FILES_DIR: optional(z.string()),
    FILES_ENDPOINT: optional(z.string().refine(isServiceAddress, { error: "must be an https address, or http on this computer" })),
    FILES_BUCKET: optional(z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, { error: "must be the name of a bucket" })),
    FILES_REGION: optional(z.string().regex(/^[a-z0-9-]{1,40}$/, { error: "must be the name of a region" })),
    FILES_KEY_ID: optional(z.string().regex(/^[\x21-\x7e]+$/, { error: "must have no spaces" })),
    FILES_SECRET: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    BUNNY_LIBRARY_ID: optional(z.string().regex(/^\d{1,12}$/, { error: "must be the number of a library" })),
    BUNNY_API_KEY: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    BUNNY_READ_KEY: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    BUNNY_TOKEN_KEY: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    SHOPIFY_STORE: optional(z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}\.myshopify\.com$/, { error: "must be like example.myshopify.com" })),
    SHOPIFY_CLIENT_ID: optional(z.string().regex(/^[\x21-\x7e]+$/, { error: "must have no spaces" })),
    SHOPIFY_CLIENT_SECRET: optional(z.string().min(16, { error: "must have at least 16 characters" })),
    STAFF_HELP: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    AI_ALLOWED: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    AI_PROVIDER: optional(z.enum(["simulated"], { error: "must be simulated, because no real provider is connected yet" })),
    SIMULATED_AI: optional(z.enum(simulatedAi, { error: `must be one of ${simulatedAi.join(", ")}` })),
    SUBSCRIPTIONS: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    REFERRALS: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    GIFTS: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    GROUP_PLACES: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    SCHOOL_LICENCES: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    SITE_FIGURES: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    LAUNCH_GATE: optional(z.enum(["true", "false"], { error: "must be true or false" }).transform((value) => value === "true")),
    RECEIPT_ISSUER: optional(z.string().transform(readJson).pipe(receiptSchema.shape.issuer)),
    RELEASE_SHA: optional(z.string().regex(/^[0-9a-f]{7,40}$/, { error: "must be a Git commit" })),
  })
  .superRefine((env, context) => {
    const { APP_ENV, APP_ORIGIN } = env;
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
    for (const name of ["DATABASE_URL", "AUTH_DATABASE_URL", "PAYMENTS_DATABASE_URL", "JOBS_DATABASE_URL"] as const) {
      const value = env[name];
      if (value && localHosts.includes(new URL(value).hostname) !== isLocalEnvironment(APP_ENV)) {
        context.addIssue({
          code: "custom",
          path: [name],
          message: "does not suit APP_ENV: use a database on this computer for development and test only",
        });
      }
    }
    const isLive = APP_ENV === "staging" || APP_ENV === "production";
    for (const name of ["DATABASE_URL", "AUTH_DATABASE_URL", "AUTH_SECRET", "SECOND_STEP_SECRET", "VISITOR_ADDRESS_HEADER"] as const) {
      if (isLive && !env[name]) context.addIssue({ code: "custom", path: [name], message: "is missing" });
    }
    for (const together of [
      ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
      ["FILES_ENDPOINT", "FILES_BUCKET", "FILES_REGION", "FILES_KEY_ID", "FILES_SECRET"],
      ["BUNNY_LIBRARY_ID", "BUNNY_API_KEY", "BUNNY_READ_KEY", "BUNNY_TOKEN_KEY"],
      ["QSTASH_TOKEN", "QSTASH_CURRENT_SIGNING_KEY", "QSTASH_NEXT_SIGNING_KEY", "JOBS_DATABASE_URL"],
    ] as const) {
      // The login for jobs also works without the queue.
      if (!together.some((name) => name !== "JOBS_DATABASE_URL" && env[name])) continue;
      for (const name of together) if (!env[name]) context.addIssue({ code: "custom", path: [name], message: "is missing" });
    }
    // The name of the shop also works alone, for its export files.
    if (env.SHOPIFY_CLIENT_ID || env.SHOPIFY_CLIENT_SECRET) {
      for (const name of ["SHOPIFY_STORE", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"] as const) if (!env[name]) context.addIssue({ code: "custom", path: [name], message: "is missing" });
    }
    for (const name of ["AI_PROVIDER", "SIMULATED_AI"] as const) {
      if (APP_ENV === "production" && env[name]) context.addIssue({ code: "custom", path: [name], message: "does not suit APP_ENV: made-up answers are never for production" });
    }
    // Anyone who can read these folders could finish another person's sign-in, or read a student's work.
    for (const [name, what] of [
      ["SIMULATED_MESSAGES_DIR", "simulated messages are"],
      ["LOCAL_FILES_DIR", "a folder for files is"],
    ] as const) {
      if (!env[name] || isLocalEnvironment(APP_ENV)) continue;
      context.addIssue({ code: "custom", path: [name], message: `does not suit APP_ENV: ${what} for development and test only` });
    }
  });

export type Env = z.infer<typeof schema>;

export function isLocalEnvironment(environment: Environment): boolean {
  return environment === "development" || environment === "test";
}

/** The web app must never hold the migration or administrator login. A pooler adds `.project` to the role. */
function databaseUrl(role: "dse_request" | "dse_auth" | "dse_payments" | "dse_jobs") {
  return optional(
    z.string().refine((value) => isUrlForRole(value, role), {
      error: `must look like postgres://${role}:password@host:5432/database, with nothing after the name`,
      abort: true, // The checks below need a readable address.
    }),
  );
}

function isUrlForRole(value: string, role: string): boolean {
  const url = URL.parse(value);
  return (
    url !== null &&
    /^postgres(ql)?:$/.test(url.protocol) &&
    (url.username === role || url.username.startsWith(`${role}.`)) &&
    url.password !== "" &&
    /^\/\w+$/.test(url.pathname) &&
    // Options here could switch off the encryption check.
    url.search === "" &&
    url.hash === ""
  );
}

/** Anything unreadable then fails the check that follows. */
function readJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isServiceAddress(value: string): boolean {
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
