import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyPaused, CompanyRefused, forgetFailures, guarded, guardedCompany } from "@/server/companies/guarded";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  forgetFailures("payments");
  forgetFailures("email");
});
afterEach(() => void vi.useRealTimers());

const works = vi.fn(() => Promise.resolve("ok"));
const fails = vi.fn(() => Promise.reject(new Error("down")));
beforeEach(() => vi.clearAllMocks());
const ask = (work: () => Promise<string>, company: "payments" | "email" = "payments") => guarded(company, 1000, work).catch((error: unknown) => error);
const failTimes = async (times: number) => { for (let count = 0; count < times; count += 1) await ask(fails); };

it("leaves a company alone after five failures in a row, and no other company", async () => {
  await failTimes(4);
  await ask(works);
  await failTimes(5);
  expect(fails).toHaveBeenCalledTimes(9);
  works.mockClear();
  expect(await ask(works)).toMatchObject({ code: "PROVIDER_UNAVAILABLE", seconds: 30 });
  expect(works).not.toHaveBeenCalled();
  expect(await ask(works, "email")).toBe("ok");
});

it("lets one call find out, waits longer each time, and opens fully when it works", async () => {
  await failTimes(5);
  for (const seconds of [30, 60, 120, 240, 300, 300]) {
    vi.advanceTimersByTime(seconds * 1000 - 1);
    expect(await ask(works)).toBeInstanceOf(CompanyPaused);
    vi.advanceTimersByTime(1);
    fails.mockClear();
    const answers = await Promise.all(Array.from({ length: 50 }, () => ask(fails)));
    expect(fails).toHaveBeenCalledTimes(1);
    expect(answers.filter((answer) => answer instanceof CompanyPaused)).toHaveLength(49);
  }
  vi.advanceTimersByTime(300_000);
  expect(await ask(works)).toBe("ok");
  await failTimes(4);
  expect(await ask(works)).toBe("ok");
});

it("gives up a call that takes too long, and counts it", async () => {
  const never = () => new Promise<string>(() => {});
  const all = Promise.all(Array.from({ length: 5 }, () => ask(never)));
  await vi.advanceTimersByTimeAsync(1000);
  expect(await all).toHaveLength(5);
  expect(await ask(works)).toBeInstanceOf(CompanyPaused);
});

it("does not count an answer that says no", async () => {
  for (let count = 0; count < 10; count += 1) await ask(() => Promise.reject(new CompanyRefused("no")));
  expect(await ask(works)).toBe("ok");
});

it("lets staff try at once", async () => {
  await failTimes(5);
  forgetFailures("payments");
  expect(await ask(works)).toBe("ok");
});

it("guards only the calls that ask somebody", async () => {
  const company = guardedCompany("payments", 1000, { name: "made up", ask: fails, read: () => "read" }, ["ask"]);
  for (let count = 0; count < 5; count += 1) await expect(company.ask()).rejects.toThrow("down");
  await expect(company.ask()).rejects.toBeInstanceOf(CompanyPaused);
  expect(company.read()).toBe("read");
});
