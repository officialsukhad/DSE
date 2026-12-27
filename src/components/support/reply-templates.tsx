"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { createTemplateRequestSchema, replyTemplatesResponseSchema, saveTemplateRequestSchema, ticketQueues, type ReplyTemplate } from "../../contracts/support-desk";
import styles from "../commerce/commerce.module.css";
import { ListOfPages, Said, StateBadge } from "../commerce/parts";
import { Select } from "../controls/select";
import { useOwnPages } from "../account/use-own-pages";
import { Action, type ActionField, type ActionValues } from "../operations/action";
import { useAll } from "../publishing/use-all";

/** Texts that staff start an answer from. Nothing here is ever sent by itself. */
export function ReplyTemplates() {
  const t = useTranslations("supportDesk");
  const pages = useOwnPages<ReplyTemplate>("/reply-templates", replyTemplatesResponseSchema);
  const [said, setSaid] = useState("");
  const fields: ActionField[] = [
    { name: "name", label: t("templateName"), max: 100 },
    { name: "queue", label: t("queue"), kind: "choice", isOptional: true, options: ticketQueues.map((id) => ({ id, label: t(`queues.${id}`) })) },
    { name: "text.en", label: t("textEn"), kind: "long", max: 4000 },
    { name: "text.zh-HK", label: t("textZh"), kind: "long", max: 4000 },
  ];
  const content = (typed: ActionValues) => ({ name: typed.name, queue: typed.queue || null, text: { en: typed["text.en"], "zh-HK": typed["text.zh-HK"] } });
  const done = (words: string) => {
    setSaid(words);
    void pages.reload();
  };
  return (
    <div className={styles.stack}>
      <p className={styles.note}>{t("templatesHelp")}</p>
      <Said>{said}</Said>
      <Action id="new template" label={t("addTemplate")} variant="primary" fields={fields} schema={createTemplateRequestSchema} call={(typed) => ({ path: "/reply-templates", body: content(typed) })} onDone={() => done(t("templateSaved"))} />
      <ListOfPages pages={pages} label={t("templates")} empty={t("noTemplates")}>
        {({ id, version, name, queue, text, archived }) => (
          <li key={id} className={styles.item}>
            <p className={styles.row}>
              <strong>{name}</strong>
              {queue && <StateBadge>{t(`queues.${queue}`)}</StateBadge>}
              {archived && <StateBadge look="wait">{t("archived")}</StateBadge>}
            </p>
            <p lang="en" className={styles.words}>
              {text.en}
            </p>
            <p lang="zh-HK" className={styles.words}>
              {text["zh-HK"]}
            </p>
            <Action
              id={`template ${id}`}
              label={t("editTemplate")}
              named={name}
              fields={[...fields, { name: "archived", label: t("archive"), help: t("archiveHelp"), kind: "yesNo" }]}
              start={{ name, queue: queue ?? "", "text.en": text.en, "text.zh-HK": text["zh-HK"], archived: archived ? "yes" : "no" }}
              schema={saveTemplateRequestSchema}
              call={(typed) => ({ method: "PUT", path: `/reply-templates/${encodeURIComponent(id)}`, body: { version, ...content(typed), archived: typed.archived === "yes" } })}
              onDone={() => done(t("templateSaved"))}
              onOutdated={() => void pages.reload()}
            />
          </li>
        )}
      </ListOfPages>
    </div>
  );
}

/** Puts a text below what is already typed. The student's language is chosen by whoever answers. */
export function StartFromTemplate({ onChoose }: { onChoose: (text: string) => void }) {
  const t = useTranslations("supportDesk");
  const locale = useLocale();
  const { items } = useAll("/reply-templates", replyTemplatesResponseSchema);
  const options = (items ?? [])
    .filter(({ archived }) => !archived)
    .flatMap(({ id, name, text }) => (locale === "en" ? (["en", "zh-HK"] as const) : (["zh-HK", "en"] as const)).map((language) => ({ id: `${id} ${language}`, label: `${name} · ${t(`language.${language}`)}`, text: text[language] })));
  if (options.length === 0) return null;
  return (
    <Select
      label={t("startFrom")}
      placeholder={t("chooseTemplate")}
      options={options.map(({ id, label }) => ({ id, label }))}
      value={null}
      onChange={(key) => {
        const chosen = options.find(({ id }) => id === key);
        if (chosen) onChoose(chosen.text);
      }}
    />
  );
}
