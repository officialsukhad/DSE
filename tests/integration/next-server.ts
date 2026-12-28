import { vi } from "vitest";
import { startAfterReply } from "./background";

vi.mock("next/server", () => ({ after: startAfterReply, connection: () => Promise.resolve() }));
