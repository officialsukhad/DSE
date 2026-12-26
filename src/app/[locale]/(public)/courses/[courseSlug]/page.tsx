import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CoursePage } from "../../../../../components/catalogue/course-page";
import { slugSchema } from "../../../../../contracts/catalogue";
import { readCourse } from "../../../../../server/public-reads";

type Props = { params: Promise<{ locale: Locale; courseSlug: string }> };

/** The page and its title need the same course, so it is read once for each request. */
const read = cache(async (slug: string, locale: Locale) => {
  if (!slugSchema.safeParse(slug).success) return { outcome: "missing" } as const;
  return readCourse(slug, locale);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, courseSlug } = await params;
  const course = await read(courseSlug, locale);
  if (course.outcome === "found") return { title: course.data.title, description: course.data.summary };
  const t = await getTranslations({ locale });
  return { title: t(course.outcome === "missing" ? "coursePage.goneTitle" : "catalogue.title") };
}

export default async function Page({ params }: Props) {
  const { locale, courseSlug } = await params;
  setRequestLocale(locale);
  const course = await read(courseSlug, locale);
  if (course.outcome === "missing") notFound();
  return <CoursePage key={courseSlug} slug={courseSlug} initial={course.outcome === "found" ? course.data : null} />;
}
