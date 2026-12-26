"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ToggleButton } from "react-aria-components";
import focus from "../controls/focus.module.css";
import styles from "./heart-button.module.css";
import { setSaved, useSaved } from "./saved";
import { useSignInAddress, useStudent } from "./use-student";

const heart = "M12 20.3 4.6 13a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.4.5.4-.5a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7z";

/** U10. Fills with one short wave when the person saves a course. If the server refuses, it empties again. */
export function HeartButton({ courseId, title }: { courseId: string; title: string }) {
  const t = useTranslations("course");
  const router = useRouter();
  const student = useStudent();
  const signInAddress = useSignInAddress();
  const { isOn, isLoaded } = useSaved("wishlist", courseId);
  // Only a press makes the wave. A course that was saved before is simply full.
  const [isWaving, setIsWaving] = useState(false);
  useEffect(() => {
    if (!isWaving) return;
    const timer = setTimeout(() => setIsWaving(false), 700);
    return () => clearTimeout(timer);
  }, [isWaving]);

  if (student.kind === "other") return null;
  const isFull = student.kind === "student" && isOn;
  return (
    <ToggleButton
      className={`${styles.heart} ${focus.ring}`}
      aria-label={t("save", { title })}
      isSelected={isFull}
      isDisabled={student.kind === "unknown" || (student.kind === "student" && !isLoaded)}
      onChange={(isSelected) => {
        if (student.kind !== "student") return router.push(signInAddress());
        setIsWaving(isSelected);
        void setSaved(student.id, "wishlist", courseId, isSelected);
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className={styles.icon}>
        {isFull && <path d={heart} className={isWaving ? `${styles.fill} ${styles.waving}` : styles.fill} />}
        <path d={heart} className={styles.outline} />
      </svg>
    </ToggleButton>
  );
}
