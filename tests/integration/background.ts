/** Next.js runs `after` work once a reply has gone. Here it starts straight away, and this list knows what is still running. */
const running: Set<Promise<void>> = ((globalThis as { workAfterReplies?: Set<Promise<void>> }).workAfterReplies ??= new Set());

export function startAfterReply(work: () => Promise<void>): void {
  const started = work().finally(() => running.delete(started));
  running.add(started);
}

/** Waits until nothing runs any more that a reply left behind. */
export async function repliesDone(): Promise<void> {
  while (running.size > 0) await Promise.all(running);
}

/**
 * Wakes the jobs once and waits for all of it. A request may have woken them already. That run holds an email while it
 * sends it, so without waiting for it a test can look before the email is there.
 */
export async function run(): Promise<void> {
  await repliesDone();
  await (await import("../../src/server/jobs/run")).runJobs();
}
