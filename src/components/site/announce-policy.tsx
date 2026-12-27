"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { announcePolicyRequestSchema, policyChangesResponseSchema } from "../../contracts/requests";
import type { PageKey } from "../../contracts/publishing";
import { shownDay } from "../catalogue/format";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Action } from "../operations/action";
import { useWorkspaceViewer } from "../shell/workspace-frame";

type AnnouncePolicyProps = { itemId: string; version: number; pageKey: PageKey; onOutdated: () => void };

/** Tells everyone once that a policy will change. It is offered while a new version waits for its day. */
export function AnnouncePolicy({ itemId, version, pageKey, onOutdated }: AnnouncePolicyProps) {
  const t = useTranslations("announcePolicy");
  const locale = useLocale();
  const viewer = useWorkspaceViewer();
  const { data, retry } = usePublicRead(withQuery("/policy-changes", { locale }), policyChangesResponseSchema);
  const [isDone, setIsDone] = useState(false);
  if (!viewer?.permissions.includes("policy.publish")) return null;
  const announced = data?.items.find(({ key }) => key === pageKey);
  return (
    <section aria-label={t("title")} className={commerce.box}>
      <h2>{t("title")}</h2>
      <p role="status">{(isDone || announced) && (announced ? t("announced", { day: shownDay(locale, announced.startsAt) }) : t("sent"))}</p>
      {!isDone && !announced && (
        <Action
          id={`announce ${itemId}`}
          label={t("send")}
          isHeld
          intro={t("intro")}
          fields={[
            { name: "summary.en", label: t("summaryEn"), help: t("summaryHelp"), kind: "long", max: 200 },
            { name: "summary.zh-HK", label: t("summaryZh"), kind: "long", max: 200 },
          ]}
          schema={announcePolicyRequestSchema}
          call={(values) => ({ path: "/policy-changes", body: { itemId, version, summary: { en: values["summary.en"], "zh-HK": values["summary.zh-HK"] } } })}
          onDone={() => {
            setIsDone(true);
            retry();
          }}
          onOutdated={onOutdated}
          explain={({ code }) => (code === "ACTION_FORBIDDEN" || code === "VALIDATION_FAILED" ? t("tooSoon") : undefined)}
        />
      )}
    </section>
  );
}
