/** With fewer requests than this, a few slow ones decide the result. */
const minimumRequests = 100;

export interface LatencyRow {
  readonly environment: string;
  readonly release: string;
  readonly route: string;
  readonly requests: number;
  readonly failed: number;
  /** 95 of every 100 requests took this many milliseconds or fewer. */
  readonly p95: number;
  readonly enough: "yes" | "too few";
}

/** One row for each route, environment and release, slowest first. Lines that are not API requests are skipped. */
export function summarise(lines: readonly string[]): LatencyRow[] {
  const groups = new Map<string, { durations: number[]; failed: number }>();
  for (const line of lines) {
    const entry = readLine(line);
    if (!entry) continue;
    const key = JSON.stringify([entry.environment ?? "unknown", entry.release ?? "unknown", entry.route]);
    const group = groups.get(key) ?? { durations: [], failed: 0 };
    group.durations.push(entry.durationMs);
    if (entry.status >= 500) group.failed += 1;
    groups.set(key, group);
  }
  return [...groups]
    .map(([key, { durations, failed }]): LatencyRow => {
      const [environment, release, route] = JSON.parse(key) as [string, string, string];
      const requests = durations.length;
      const p95 = durations.sort((a, b) => a - b)[Math.ceil(requests * 0.95) - 1]!;
      return { environment, release, route, requests, failed, p95, enough: requests < minimumRequests ? "too few" : "yes" };
    })
    .sort((a, b) => b.p95 - a.p95);
}

interface RequestLine {
  readonly environment?: string;
  readonly release?: string;
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
}

function readLine(line: string): RequestLine | undefined {
  try {
    const entry = JSON.parse(line);
    const isRequest = entry?.event === "request.finished" || entry?.event === "request.failed";
    return isRequest && typeof entry.durationMs === "number" ? entry : undefined;
  } catch {
    return undefined; // Next.js prints lines of its own.
  }
}
