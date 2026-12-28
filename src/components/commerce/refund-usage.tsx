"use client";

import { useLocale, useTranslations } from "next-intl";
import { refundUsageSchema } from "../../contracts/learning";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { shownIn } from "../publishing/form-values";
import styles from "./commerce.module.css";
import { Section } from "./parts";

/** How much of the courses was used, for whoever decides about the refund. It decides nothing by itself. */
export function RefundUsage({ refundId }: { refundId: string }) {
  const t = useTranslations("staffRefunds.usage");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(`/managed-refunds/${encodeURIComponent(refundId)}/usage`, refundUsageSchema);
  return (
    <Section title={t("title")}>
      {!data && !failure && <p role="status" data-loading="">{all("a11y.loadingContent")}</p>}
      {failure && (
        <div role="alert" className={styles.row}>
          <p>{t("failed")}</p>
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        </div>
      )}
      {data && (
        <>
          {data.placesTaken !== null && <p>{t("places", { places: data.placesTaken })}</p>}
          {!!data.deletedAccounts && <p>{t("deletedAccounts", { count: data.deletedAccounts })}</p>}
          <ul className={styles.list}>
            {data.courses.map((course) => (
              <li key={course.courseId} className={styles.item}>
                <span className={styles.name}>{shownIn(locale, course.title)}</span>
                <span>{course.watchedPercent === null ? t("noVideo") : t("watched", { percent: course.watchedPercent })}</span>
                <span>{t(data.placesTaken === null ? "lessons" : "lessonsOfAll", { opened: course.lessonsOpened, count: course.lessons })}</span>
                <span>{t("other", { documents: course.documentsOpened, tests: course.testsStarted, works: course.worksSubmitted })}</span>
                <span className={styles.note}>{course.lastUsedAt ? t("last", { time: shownMoment(locale, course.lastUsedAt) }) : t("never")}</span>
              </li>
            ))}
          </ul>
          <p className={styles.note}>{t("honest")}</p>
        </>
      )}
    </Section>
  );
}
