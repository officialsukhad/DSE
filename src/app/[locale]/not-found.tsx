import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { StateMessage } from "../../components/states/state-message";
import { destinationPath } from "../../contracts/routes";

export default function NotFound() {
  const t = useTranslations();
  return (
    <StateMessage
      kind="unavailable"
      isPage
      title={t("error.notFound.title")}
      message={t("error.notFound.message")}
      actions={<Link href={destinationPath(useLocale(), "public", "home")}>{t("action.goHome")}</Link>}
    />
  );
}
