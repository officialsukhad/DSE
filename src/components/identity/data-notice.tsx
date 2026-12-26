import { useTranslations } from "next-intl";
import { Section } from "../account/section";
import styles from "./identity.module.css";

const parts = ["required", "purpose", "recipients", "rights"] as const;

/** What people must be told before they send their details: why, who gets them, what is optional, and their rights. */
export function DataNotice() {
  const t = useTranslations("identity.dataNotice");
  return (
    <Section title={t("title")}>
      <ul className={`${styles.note} ${styles.notice}`}>
        {parts.map((part) => (
          <li key={part}>{t(part)}</li>
        ))}
      </ul>
    </Section>
  );
}
