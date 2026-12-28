"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { z } from "zod";
import type { tutorPlaceSchema } from "../../contracts/assistant";
import { destinationPath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import { useAssistant } from "./assistant";

export type TutorPlace = z.infer<typeof tutorPlaceSchema>;

/** What a question is about, as it stands in the address of the AI tutor. */
export const placeQuery = (place: TutorPlace): Record<string, string | undefined> => {
  switch (place.kind) {
    case "subject":
      return { subject: place.subject };
    case "lesson":
      return { course: place.courseId, lesson: place.lessonId, at: place.atSeconds ? String(place.atSeconds) : undefined };
    case "document":
      return { document: place.documentId, page: place.page ? String(place.page) : undefined };
    case "mistake":
      return { mistake: place.mistakeId };
  }
};

/** A link to the AI tutor from what the student is looking at. It is not there while the tutor is off. */
export function AskAi({ place }: { place: TutorPlace }) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const { data } = useAssistant();
  if (!data || data.tutor.state === "off") return null;
  return (
    <p>
      <Link href={withQuery(destinationPath(locale, "student", "aiTutor") as `/${string}`, placeQuery(place))}>{t("ask")}</Link>
    </p>
  );
}
