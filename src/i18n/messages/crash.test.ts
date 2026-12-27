import { expect, it } from "vitest";
import { locales } from "../locales";
import { crash } from "./crash";
import { messages } from ".";

it("the last error page says the same as the others", () => {
  for (const locale of locales) {
    const { action, error } = messages[locale];
    expect(crash[locale]).toEqual({ title: error.internal.title, message: error.internal.messageWithoutRequestId, tryAgain: action.tryAgain });
  }
});
