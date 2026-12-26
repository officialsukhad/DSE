import { vi } from "vitest";

/** Next.js runs `after` work once a reply has gone. Outside Next.js, it runs straight away. */
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void work(), connection: () => Promise.resolve() }));
