import { test as base } from "@playwright/test";
import { watchContext } from "./after-failure";

/** For the journeys on the real server. When one fails, the log says what each of its browser windows was doing. */
export const test = base.extend<{ standing: void }>({
  standing: [
    async ({ browser, context: first }, provide, info) => {
      const looks = [watchContext(first)];
      const watch = (context: Parameters<typeof watchContext>[0]) => looks.push(watchContext(context));
      browser.on("context", watch);
      await provide();
      browser.off("context", watch);
      if (info.status !== info.expectedStatus) console.log([info.title, ...(await Promise.all(looks.map((look) => look()))).flat()].join("\n  "));
    },
    { auto: true },
  ],
});
