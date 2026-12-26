import { destinationPath, inLocale, linkedPagePath, linkedPages, type LinkedPage } from "../../contracts/routes";
import type { SignInStep, Viewer } from "../../contracts/viewer";
import { isLocale, type Locale } from "../../i18n/locales";
import { builtDestinations } from "../shell/built-destinations";

const identityPages = ["signIn", "register", "recover", "completeProfile"] as const satisfies readonly LinkedPage[];

export type StepPage = "signIn" | "completeProfile";

const stepPages: Readonly<Record<SignInStep, StepPage>> = {
  verifyEmail: "signIn",
  setUpSecondStep: "signIn",
  secondStep: "signIn",
  acceptTerms: "completeProfile",
  confirmDetails: "completeProfile",
  // The server no longer asks for this step. It goes from the contract next.
  verifyPhone: "completeProfile",
};

/** The page to return to, in the language in use. Null unless it is a page of this site that is not part of signing in. */
export function safeNext(next: string | null, locale: Locale): string | null {
  if (!next?.startsWith("/")) return null;
  // Resolved as a browser would, so that "//", "\" and ".." cannot lead elsewhere.
  const site = "https://site.invalid";
  let url: URL;
  try {
    // `URL.parse` would be shorter, but Safari before 18 does not have it.
    url = new URL(next, site);
  } catch {
    return null;
  }
  if (url.origin !== site) return null;
  const [, language, ...rest] = url.pathname.split("/");
  if (!isLocale(language)) return null;
  const page = `/${rest.join("/")}`;
  if (identityPages.some((key) => page === linkedPages[key].path || page === `${linkedPages[key].path}/`)) return null;
  return inLocale(url.pathname + url.search + url.hash, locale);
}

/** Adds the page to return to, if there is one. */
export function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

/** Where the person belongs now. `page` is null once every step is done. */
export function placeFor(
  viewer: Viewer | null,
  locale: Locale,
  next: string | null,
): { page: StepPage | null; href: string } {
  if (viewer && viewer.nextStep === null) return { page: null, href: next ?? firstPage(viewer, locale) };
  const page = viewer?.nextStep ? stepPages[viewer.nextStep] : "signIn";
  return { page, href: withNext(linkedPagePath(locale, page), next) };
}

/** The first page of the person's first workspace. Their account says so if they have none. */
export function firstPage({ workspaces }: Viewer, locale: Locale): string {
  const workspace = workspaces.find((candidate) => builtDestinations[candidate]?.includes("home"));
  return workspace ? destinationPath(locale, workspace, "home") : linkedPagePath(locale, "account");
}
