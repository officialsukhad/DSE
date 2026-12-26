"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { CourseDetail } from "../../contracts/catalogue";
import { Button } from "../controls/button";
import styles from "./course-page.module.css";
import { setSaved, useSaved } from "./saved";
import { useSignInAddress, useStudent } from "./use-student";

/** Joining is a promise from the school to get in touch, so it shows only once the server has confirmed it. */
export function WaitlistButton({ course }: { course: Pick<CourseDetail, "id" | "enrolment"> }) {
  const t = useTranslations("coursePage");
  const router = useRouter();
  const student = useStudent();
  const signInAddress = useSignInAddress();
  const { isOn, isPending, isLoaded } = useSaved("waitlist", course.id);
  const isWaiting = isPending ? !isOn : isOn;

  if (course.enrolment === "open") return null;
  if (student.kind === "other") return <p className={styles.note}>{t("studentsOnly")}</p>;
  if (student.kind === "signedOut") {
    return (
      <>
        <Button variant="primary" onPress={() => router.push(signInAddress())}>
          {t("signInToWait")}
        </Button>
        <p className={styles.note}>{t("waitlistHelp")}</p>
      </>
    );
  }
  const isReady = student.kind === "student" && isLoaded;
  return (
    <>
      <Button
        variant={isWaiting ? "outline" : "primary"}
        isDisabled={!isReady}
        isBusy={isPending}
        onPress={() => {
          if (student.kind === "student" && !isPending) void setSaved(student.id, "waitlist", course.id, !isWaiting);
        }}
      >
        {t(isWaiting ? "leaveWaitlist" : "joinWaitlist")}
      </Button>
      <p role="status" className={styles.note}>
        {isWaiting ? t("onWaitlist") : t("waitlistHelp")}
      </p>
    </>
  );
}
