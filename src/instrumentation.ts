/** Next.js runs this once when a server starts, before it handles requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { readEnv } = await import("./server/env");
  const { log } = await import("./server/log");
  const { startTracing } = await import("./server/tracing");
  const env = readEnv(process.env);
  startTracing(env);
  if (!env.DATABASE_URL) log("warn", "database.notConfigured");
}
