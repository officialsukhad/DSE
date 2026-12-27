"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { managedTutorsResponseSchema } from "../../contracts/operations";
import { destinationPath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame } from "../commerce/parts";
import { ContentPage } from "../publishing/content-pages";
import { NeedsPermission } from "../publishing/staff-frame";
import { FeaturedCourses } from "./featured-courses";

const profiles = { view: "profiles" } as const;

/** P28b. Who teaches how much, the courses on the home page, and the public profiles. */
export function TutorsPage() {
  const query = useSearchParams();
  const showsProfiles = query.get("view") === profiles.view || query.has("item");
  const page = useRef<HTMLDivElement>(null);
  const before = useRef(showsProfiles);
  useEffect(() => {
    // The path stays the same, so the shell does not move the focus.
    if (before.current === showsProfiles) return;
    before.current = showsProfiles;
    page.current?.querySelector("h1")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [showsProfiles]);
  return <div ref={page}>{showsProfiles ? <Profiles /> : <Workload />}</div>;
}

function Profiles() {
  const t = useTranslations("library");
  return (
    <>
      <p>
        <Link href={destinationPath(useLocale(), "admin", "tutors")}>{t("tutors")}</Link>
      </p>
      <ContentPage kinds={["tutors"]} keeps={profiles} />
    </>
  );
}

function Workload() {
  const t = useTranslations("library");
  const locale = useLocale();
  const here = destinationPath(locale, "admin", "tutors") as `/${string}`;
  return (
    <NeedsPermission anyOf={["role.grant"]}>
      <PageFrame title={t("tutors")} intro={t("tutorsIntro")}>
        <p>
          <Link href={withQuery(here, profiles)}>{t("toProfiles")}</Link>
        </p>
        <OwnList path="/managed-tutors" reply={managedTutorsResponseSchema} label={t("tutors")} empty={t("noTutors")}>
          {({ id, name, courses, students, waitingWork, profileId }) => (
            <li key={id} className={commerce.item}>
              <strong>{name ?? t("noName")}</strong>
              <p className={commerce.note}>{[t("courses", { count: courses }), t("students", { count: students }), ...(waitingWork > 0 ? [t("waiting", { count: waitingWork })] : [])].join(" · ")}</p>
              <p>{profileId ? <Link href={withQuery(here, { ...profiles, item: profileId })}>{t("profileOf", { name: name ?? t("noName") })}</Link> : t("noProfile")}</p>
            </li>
          )}
        </OwnList>
        <p>
          {t("moveHint")} <Link href={destinationPath(locale, "admin", "courses")}>{t("toCourses")}</Link>
        </p>
        <FeaturedCourses />
      </PageFrame>
    </NeedsPermission>
  );
}
