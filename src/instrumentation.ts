/** Next.js runs this once when a server starts, before it handles requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { readEnv } = await import("./server/env");
  const { log } = await import("./server/log");
  const { DATABASE_URL } = readEnv(process.env);
  if (!DATABASE_URL) log("warn", "database.notConfigured");
}
