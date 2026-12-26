"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import { publicPageSchema } from "../../contracts/site-content";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { TextBlocks } from "../site/text-blocks";
import styles from "./commerce.module.css";
import { PageFrame } from "./parts";

/** The refund policy as it was when this order was made. */
export function RefundTermsPage({ orderId }: { orderId: string }) {
  if (!useWorkspaceViewer()) return null;
  return <RefundTerms orderId={orderId} />;
}

function RefundTerms({ orderId }: { orderId: string }) {
  const t = useTranslations("orders");
  const locale = useLocale();
  const { data: terms, failure, reload } = useOwn(withQuery(`/orders/${encodeURIComponent(orderId)}/refund-terms`, { locale }), publicPageSchema);
  // Without a reply the page says nothing about a newer version.
  const { data: newest } = usePublicRead(withQuery("/pages/refunds", { locale }), publicPageSchema);
  return (
    <PageFrame
      title={terms?.title ?? t("refundTerms")}
      back={{ href: linkedPagePath(locale, "purchase", { orderId }), label: t("backToOrder") }}
      isLoading={!terms && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {terms && (
        <>
          <p>{t("termsOfOrder", { version: String(terms.version), date: shownDay(locale, terms.updatedAt) })}</p>
          {newest && newest.version !== terms.version && (
            <p className={`${styles.box} ${styles.warning}`}>
              {t("newerTerms")}{" "}
              <Link href={linkedPagePath(locale, "policy", { policy: "refunds" })}>{t("readNewerTerms")}</Link>
            </p>
          )}
          <p>{terms.summary}</p>
          <TextBlocks blocks={terms.body} level={2} />
        </>
      )}
    </PageFrame>
  );
}
