"use client";

import { useTranslations } from "next-intl";
import { Button } from "../../components/controls/button";
import { StateMessage } from "../../components/states/state-message";

/** A page that failed to render. The header stays, and the failure's detail is never shown. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  const t = useTranslations();
  return (
    <StateMessage
      kind="error"
      isPage
      title={t("error.internal.title")}
      message={t("error.internal.messageWithoutRequestId")}
      actions={
        <Button variant="outline" onPress={retry}>
          {t("action.tryAgain")}
        </Button>
      }
    />
  );
}
