import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

const current = new AsyncLocalStorage<string>();

/** Runs a request's work so that anything inside it can read the request's ID. */
export const withRequestId = <Result>(id: string, work: () => Promise<Result>): Promise<Result> => current.run(id, work);

/** For audit records, so that each one matches a line in the log. Null outside an API request. */
export const requestId = (): string | null => current.getStore() ?? null;
