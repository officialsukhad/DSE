"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { accessSources, enrolmentsResponseSchema, learnerAccessSchema } from "../../contracts/operations";
import { linkedPagePath } from "../../contracts/routes";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { hongKongToday } from "../learning/time";
import { ExportForm } from "../operations/export-form";
import { shownIn } from "../publishing/form-values";
import { useOffers } from "../offers/offers";
import { NeedsPermission } from "../publishing/staff-frame";
import { useCoursesOnSale } from "./access-change";
import { AccessFacts } from "./learner-page";

/** A source that is switched off is not offered as a choice. */
const isOffered = (source: (typeof accessSources)[number], { subscriptions, gifts, groups, schoolLicences }: ReturnType<typeof useOffers>) =>
  source === "subscription" ? subscriptions : source === "gift" ? gifts : source === "group" ? groups || schoolLicences : true;

/** Days from today, for access that ends soon. */
const soon = ["7", "30"] as const;
const dayAfter = (days: number) => hongKongToday(Date.now() + days * 24 * 60 * 60 * 1000);

/** P28b. Who has which course. A change starts from the student, or from several picked on the Students page. */
export function EnrolmentsPage() {
  return (
    <NeedsPermission anyOf={["access.grant"]}>
      <Enrolments />
    </NeedsPermission>
  );
}

function Enrolments() {
  const t = useTranslations("learners");
  const exports = useTranslations("exports");
  const locale = useLocale();
  const offers = useOffers();
  const courses = useCoursesOnSale().options ?? [];
  return (
    <PageFrame title={t("enrolments")} intro={t("enrolmentsIntro")} isWide>
      <StaffList
        path="/enrolments"
        reply={enrolmentsResponseSchema}
        label={t("enrolments")}
        empty={t("noEnrolments")}
        choices={[
          { key: "courseId", label: t("course"), options: courses },
          { key: "state", label: t("accessState"), options: learnerAccessSchema.shape.state.options.map((id) => ({ id, label: t(`accessStates.${id}`) })) },
          { key: "source", label: t("source"), options: accessSources.filter((id) => isOffered(id, offers)).map((id) => ({ id, label: t(`sources.${id}`) })) },
          { key: "ends", label: t("ends"), options: soon.map((id) => ({ id, label: t("endsWithin", { count: Number(id) }) })), asks: (id) => ({ endsBefore: dayAfter(Number(id)), state: "active" }) },
        ]}
      >
        {(enrolment) => (
          <li key={enrolment.id} className={commerce.item}>
            <p className={commerce.row}>
              <Link href={linkedPagePath(locale, "adminLearner", { learnerId: enrolment.learner.id })} className={commerce.name}>
                {enrolment.learner.name ?? t("noName")}
              </Link>
              <span className={commerce.note}>{enrolment.learner.email}</span>
            </p>
            <p>{shownIn(locale, enrolment.course.title)}</p>
            <AccessFacts access={enrolment} workspace="admin" />
          </li>
        )}
      </StaffList>
      <Section title={exports("title")}>
        <ExportForm kinds={["enrolments"]} courses={courses} />
      </Section>
    </PageFrame>
  );
}
