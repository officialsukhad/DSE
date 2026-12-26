import { useTranslations } from "next-intl";
import { Section } from "../account/section";
import styles from "./identity.module.css";

const parts = ["purpose", "recipients", "rights"] as const;

/** What people must be told before they send their details: why, who gets them, what is optional, and their rights. */
export function DataNotice({ required }: { required: "requiredToRegister" | "requiredToContinue" }) {
  const t = useTranslations("identity.dataNotice");
  return (
    <Section title={t("title")}>
      <ul className={`${styles.note} ${styles.notice}`}>
        <li>{t(required)}</li>
        {parts.map((part) => (
          <li key={part}>{t(part)}</li>
        ))}
      </ul>
    </Section>
  );
}
