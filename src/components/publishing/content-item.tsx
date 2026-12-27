"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, type ComponentType } from "react";
import type { z } from "zod";
import {
  contentHistoryResponseSchema,
  contentItemSchema,
  legalPageKeys,
  type ContentDraft,
  type ContentItem,
  type ContentKind,
} from "../../contracts/publishing";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { ActionPanel } from "./action-panel";
import { checkContent, contentName, emptyContent, missingFromContent, refusedContent, type ContentForm } from "./content-draft";
import { isAcceptedByAll } from "../site/accepted-pages";
import { AnnouncePolicy } from "../site/announce-policy";
import { contentFields, type FieldsProps } from "./content-fields";
import { ContentPreview } from "./content-preview";
import { DraftForm } from "./draft-form";
import { formOf, shownIn } from "./form-values";
import { focusField } from "./problem-list";
import styles from "./publishing.module.css";
import { StaffFrame } from "./staff-frame";
import { StatusLine } from "./status";
import { useDraft } from "./use-draft";

type AnyItem = ContentItem<ContentKind>;

/** The reply about an item holds that kind only, which the types of a list of kinds cannot say. */
const replyFor = Object.fromEntries(
  (["pages", "articles", "faqs", "tutors", "batches", "reviews"] as const).map((kind) => [kind, contentItemSchema(kind)]),
) as unknown as Record<ContentKind, z.ZodType<AnyItem>>;

const contentPath = (kind: ContentKind, id: string): `/${string}` => `/site-content/${kind}/${encodeURIComponent(id)}`;

type FieldsOf = ComponentType<FieldsProps<ContentKind>>;
const fieldsOf = contentFields as unknown as Record<ContentKind, FieldsOf>;

/** Writes an item that does not exist yet. It is created by the first save. */
export function NewContent({
  kind,
  backHref,
  onCreated,
}: {
  kind: Exclude<ContentKind, "pages">;
  backHref: string;
  onCreated: (id: string) => void;
}) {
  const t = useTranslations();
  const empty = useMemo(() => formOf<ContentDraft<ContentKind>>(emptyContent[kind]), [kind]);
  const work = useDraft<ContentForm>(`${kind} new`, 0, empty);
  const Fields = fieldsOf[kind];
  return (
    <StaffFrame title={t(`content.add.${kind}`)} backHref={backHref}>
      <DraftForm
        work={work}
        request={(content) => ({ method: "POST", path: `/site-content/${kind}`, body: { content }, isKeyed: true })}
        reply={replyFor[kind]}
        check={(form) => checkContent(t, kind, form)}
        refused={(fields) => refusedContent(t, kind, fields)}
        onSaved={({ id }) => onCreated(id)}
      >
        <Fields form={work.form} change={work.change} slugFixed={false} />
      </DraftForm>
    </StaffFrame>
  );
}

export function ContentItemPage({ kind, id, backHref }: { kind: ContentKind; id: string; backHref: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: item, failure, reload, set } = useOwn(contentPath(kind, id), replyFor[kind]);
  const isPage = item !== null && "key" in item.content;
  return (
    <StaffFrame
      title={
        item
          ? isPage && "key" in item.content
            ? t(`content.pageKey.${item.content.key}`)
            : contentName(locale, item.content) || t("publishing.untitled")
          : t(`content.kind.${kind}`)
      }
      intro={item && <StatusLine item={item} />}
      backHref={backHref}
      isLoading={!item && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {item && <ContentEditor kind={kind} item={item} onChanged={set} onOutdated={() => void reload()} />}
    </StaffFrame>
  );
}

type ContentEditorProps = { kind: ContentKind; item: AnyItem; onChanged: (item: AnyItem) => void; onOutdated: () => void };

function ContentEditor({ kind, item, onChanged, onOutdated }: ContentEditorProps) {
  const t = useTranslations();
  const { id, version, content, canEdit, slugFixed, actions, live, updatedAt } = item;
  const savedForm = useMemo(() => formOf<ContentDraft<ContentKind>>(content), [content]);
  const work = useDraft<ContentForm>(`${kind} ${id}`, version, savedForm);
  const Fields = fieldsOf[kind];
  const isUnsaved = canEdit && work.isChanged;
  return (
    <>
      {canEdit ? (
        <>
          {live?.state === "published" && <p className={styles.note}>{t("publishing.editsLive")}</p>}
          <DraftForm
            work={work}
            request={(typed) => ({ method: "PUT", path: `${contentPath(kind, id)}/draft`, body: { version, content: typed } })}
            reply={replyFor[kind]}
            check={(form) => checkContent(t, kind, form)}
            refused={(fields) => refusedContent(t, kind, fields)}
            onSaved={onChanged}
            onOutdated={onOutdated}
          >
            <Fields form={work.form} change={work.change} slugFixed={slugFixed} />
          </DraftForm>
        </>
      ) : (
        <p>{t("publishing.cannotEdit")}</p>
      )}
      <ActionPanel
        item={item}
        actions={actions}
        path={`${contentPath(kind, id)}/actions`}
        reply={replyFor[kind]}
        isUnsaved={isUnsaved}
        missing={() => missingFromContent(t, kind, content)}
        refused={(fields) => refusedContent(t, kind, fields)}
        {...(canEdit && { onOpenProblem: focusField })}
        {...("key" in content && isAcceptedByAll(content.key) && { publishNote: t("content.acceptedByAll") })}
        onDone={onChanged}
        onOutdated={onOutdated}
      />
      {"key" in content && item.working?.state === "scheduled" && legalPageKeys.some((key) => key === content.key) && (
        <AnnouncePolicy itemId={id} version={version} pageKey={content.key} onOutdated={onOutdated} />
      )}
      <ContentPreview id={id} kind={kind} content={content} updatedAt={updatedAt} />
      <ContentHistory
        key={live?.number ?? 0}
        kind={kind}
        item={item}
        canRestore={actions.includes("restore") && !isUnsaved}
        onRestored={onChanged}
        onOutdated={onOutdated}
      />
    </>
  );
}

type ContentHistoryProps = {
  kind: ContentKind;
  item: AnyItem;
  canRestore: boolean;
  onRestored: (item: AnyItem) => void;
  onOutdated: () => void;
};

function ContentHistory({ kind, item, canRestore, onRestored, onOutdated }: ContentHistoryProps) {
  const t = useTranslations();
  const locale = useLocale();
  const path = contentPath(kind, item.id);
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = useOwnPages(
    `${path}/history`,
    contentHistoryResponseSchema,
  );
  const request = useRequest();
  const restore = async (number: number) => {
    const body = { action: "restore", version: item.version, number };
    const result = await request.send({ method: "POST", path: `${path}/actions`, body, reply: replyFor[kind], isKeyed: true });
    if (result?.ok) onRestored(result.data);
    else if (result?.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <section className={styles.section}>
      <h2>{t("publishing.history")}</h2>
      {isLoaded && items.length === 0 && <p>{t("content.noVersions")}</p>}
      {items.length > 0 && item.actions.includes("restore") && <p className={styles.note}>{t("content.restoreIntro")}</p>}
      <FormProblem failure={request.failure ?? failure ?? moreFailure} waitSeconds={request.waitSeconds} />
      {failure && (
        <div>
          <Button onPress={() => void reload()}>{t("action.tryAgain")}</Button>
        </div>
      )}
      <ul className={styles.list}>
        {items.map(({ number, publishedAt, byName, title }) => (
          <li key={number} className={styles.item}>
            <div className={styles.itemText}>
              <strong>{shownIn(locale, title)}</strong>
              <span className={styles.note}>
                {t("publishing.historyLine", {
                  date: shownMoment(locale, publishedAt),
                  number,
                  name: byName ?? t("publishing.unknownPerson"),
                })}
              </span>
            </div>
            {canRestore && (
              <Button variant="outline" isBusy={request.isPending} onPress={() => void restore(number)}>
                {t("content.restoreNamed", { number })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hasMore && (
        <div>
          <Button variant="outline" onPress={() => void showMore()}>
            {t("publishing.more")}
          </Button>
        </div>
      )}
    </section>
  );
}
