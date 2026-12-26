/** Next.js runs this once when a server starts, before it handles requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { readEnv } = await import("./server/env");
  readEnv(process.env);
}
