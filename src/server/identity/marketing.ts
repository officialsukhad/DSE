import "server-only";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import type { marketingShownSchema } from "../../contracts/identity";
import { marketingWordings } from "../../contracts/marketing-wording";

export type MarketingShown = z.infer<ReturnType<typeof marketingShownSchema>>;

/** An older text is fine, because a page can stay open while a new version of the site goes live. */
export const checkMarketingShown = (shown: MarketingShown | undefined): FieldError[] =>
  shown && !Object.hasOwn(marketingWordings, shown.wording) ? [{ path: "marketingShown.wording", code: "INVALID_FORMAT" }] : [];
