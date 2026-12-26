import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";

/** Tutors and questions have no page of their own, so a link goes to their place in the list. */
export const tutorAddress = (locale: Locale, slug: string) => `${destinationPath(locale, "public", "ourTutors")}#${slug}`;
export const faqAddress = (locale: Locale, id: string) => `${linkedPagePath(locale, "help")}#faq-${id}`;
