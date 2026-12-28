"use client";

import { useLocale, useTranslations } from "next-intl";
import { postHistoryResponseSchema } from "../../contracts/community";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { OwnList } from "../commerce/parts";
import { PostText } from "./post-text";

/** What a post said at each time, and what its thread was called. For its author and moderators. */
export function EarlierTexts({ postId }: { postId: string }) {
  const t = useTranslations("community");
  const locale = useLocale();
  return (
    <OwnList path={`/community/posts/${encodeURIComponent(postId)}/history`} reply={postHistoryResponseSchema} label={t("history")} empty={t("noHistory")}>
      {({ revision, at, body, title }) => (
        <li key={revision} className={commerce.item}>
          <span className={commerce.note}>{shownMoment(locale, at)}</span>
          {title && (
            <p>
              <strong>{title}</strong>
            </p>
          )}
          <PostText text={body} />
        </li>
      )}
    </OwnList>
  );
}
