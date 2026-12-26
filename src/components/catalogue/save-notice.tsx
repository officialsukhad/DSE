"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { useStore } from "../identity/store";
import { saveProblem, type SaveProblem } from "./saved";
import styles from "./save-notice.module.css";

/** Says why a heart or a waitlist went back to what it was. It stays until it is closed or something else is saved. */
export function SaveNotice() {
  const t = useTranslations();
  const problem = useStore(saveProblem);
  useEffect(() => () => saveProblem.reset(), []);

  const wording = ({ list, failure }: SaveProblem) => {
    if (failure.code === "NOT_FOUND") return t("course.courseGone");
    if (failure.code === "ACTION_FORBIDDEN") return t(list === "wishlist" ? "course.listFull" : "coursePage.waitlistFull");
    if (failure.code === "CONFLICT") return t("coursePage.waitlistOpen");
    const { title } = failureWording(t, failure);
    return list === "wishlist" ? t("course.saveFailed", { title }) : `${t("coursePage.waitlistFailed")} ${title}`;
  };
  return (
    <div role="alert" className={styles.place}>
      {problem && (
        <div className={styles.notice}>
          <p>{wording(problem)}</p>
          <Button onPress={() => saveProblem.reset()}>{t("action.close")}</Button>
        </div>
      )}
    </div>
  );
}
