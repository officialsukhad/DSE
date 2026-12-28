import type { BrowserContext, Page, Request } from "@playwright/test";

/** Watches the pages of one browser window. The answer says what they were doing, for the log of a test that failed. */
export function watchContext(context: BrowserContext): () => Promise<string[]> {
  const requests = watchRequests(context);
  // The browser gets this before anything that the test asks for later.
  const ready = context.addInitScript(rememberClicks).catch(() => undefined);
  return async () => {
    await ready;
    return [...(await Promise.all(context.pages().map(async (page) => `${page.url()}: ${await stateOf(page)}`))), ...requests()];
  };
}

type Clicked = { readonly on: string; readonly at: number };

/** Runs in the page before its own code. It only listens, so it changes nothing about the test. */
function rememberClicks() {
  const clicks: Clicked[] = [];
  Object.assign(window, { clicksOfTest: clicks });
  const remember = ({ target }: Event) => clicks.push({ on: target instanceof Element ? `${target.tagName} "${target.textContent.slice(0, 40)}"` : "page", at: performance.now() });
  window.addEventListener("click", remember, { capture: true });
}

/** Whether the page still draws, and which clicks reached it. A page that stands still may not answer at all. */
async function stateOf(page: Page): Promise<string> {
  const look = page.evaluate(async () => {
    const from = performance.now();
    const drawn = await Promise.race([
      new Promise<string>((done) => requestAnimationFrame(() => done(`drew after ${Math.round(performance.now() - from)} ms`))),
      new Promise<string>((done) => setTimeout(() => done("DREW NOTHING for 2000 ms"), 2_000)),
    ]);
    const clicks = (window as unknown as { clicksOfTest?: Clicked[] }).clicksOfTest ?? [];
    return [drawn, document.visibilityState, ...clicks.slice(-5).map(({ on, at }) => `click on ${on} ${Math.round(from - at)} ms ago`)].join(", ");
  });
  const silent = new Promise<string>((done) => setTimeout(() => done("NO ANSWER for 4000 ms"), 4_000));
  return Promise.race([look.catch(() => "closed or changing"), silent]);
}

/** Remembers the requests of a test. The answer has all that still wait and the last ones, and how long each took. */
function watchRequests(context: BrowserContext): () => string[] {
  const seen = new Map<Request, { readonly from: number; end?: string }>();
  const since = (from: number) => `${Date.now() - from} ms`;
  const end = (request: Request, how: string) => {
    const entry = seen.get(request);
    if (entry) entry.end = `${how} after ${since(entry.from)}`;
  };
  context.on("request", (request) => seen.set(request, { from: Date.now() }));
  context.on("requestfinished", (request) => end(request, "finished"));
  context.on("requestfailed", (request) => end(request, `failed (${request.failure()?.errorText})`));
  return () =>
    [...seen].filter(([, { end }], place) => !end || place >= seen.size - 15).map(([request, { from, end }]) => `${request.method()} ${request.url()}: ${end ?? `STILL WAITING after ${since(from)}`}, started ${since(from)} ago`);
}
