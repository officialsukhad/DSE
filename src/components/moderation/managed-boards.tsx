"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { createBoardRequestSchema, managedBoardsResponseSchema, saveBoardRequestSchema, type ManagedBoard } from "../../contracts/community";
import { useOwnPages } from "../account/use-own-pages";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said, StateBadge } from "../commerce/parts";
import { Action, type ActionField, type ActionValues } from "../operations/action";
import { useSubjects } from "../planning/use-subjects";
import { shownIn } from "../publishing/form-values";

/** The steps that are offered. Others that were saved before stay as they are. */
const waits = [0, 10, 30, 60, 300, 900, 3600] as const;

/** Boards for a subject or a group, how often one person may write, and whether posts wait first. */
export function ManagedBoards() {
  const t = useTranslations("moderation");
  const all = useTranslations("community");
  const locale = useLocale();
  const subjects = useSubjects();
  const pages = useOwnPages<ManagedBoard>("/managed-boards", managedBoardsResponseSchema);
  const [said, setSaid] = useState("");
  const wait = (seconds: number) => (seconds === 0 ? t("noWait") : seconds < 60 ? all("slowSeconds", { count: seconds }) : all("slowMinutes", { count: Math.ceil(seconds / 60) }));
  const fields = (current = 0): ActionField[] => [
    { name: "title.en", label: t("titleEn"), max: 200 },
    { name: "title.zh-HK", label: t("titleZh"), max: 200 },
    { name: "description.en", label: t("aboutEn"), kind: "long", isOptional: true, max: 200 },
    { name: "description.zh-HK", label: t("aboutZh"), kind: "long", isOptional: true, max: 200 },
    { name: "slowModeSeconds", label: t("slowMode"), help: t("slowHelp"), kind: "choice", options: [...new Set([...waits, current])].sort((a, b) => a - b).map((seconds) => ({ id: String(seconds), label: wait(seconds) })) },
    { name: "isHeldFirst", label: t("heldFirst"), help: t("heldHelp"), kind: "yesNo" },
  ];
  const content = (typed: ActionValues) => ({
    title: { en: typed["title.en"], "zh-HK": typed["title.zh-HK"] },
    description: typed["description.en"] || typed["description.zh-HK"] ? { en: typed["description.en"], "zh-HK": typed["description.zh-HK"] } : null,
    slowModeSeconds: Number(typed.slowModeSeconds || 0),
    isHeldFirst: typed.isHeldFirst === "yes",
  });
  const done = (title: string) => {
    setSaid(t("boardSaved", { title }));
    void pages.reload();
  };
  return (
    <div className={commerce.stack}>
      <p>{t("boardsHelp")}</p>
      <Said>{said}</Said>
      <Action
        id="new board"
        label={t("newBoard")}
        variant="primary"
        fields={[
          { name: "kind", label: t("boardKind"), help: t("boardKindHelp"), kind: "choice", options: (["group", "subject"] as const).map((id) => ({ id, label: t(`boardKinds.${id}`) })) },
          { name: "subject", label: t("subject"), help: t("subjectHelp"), kind: "choice", isOptional: true, options: subjects.every([]) },
          ...fields(),
        ]}
        start={{ slowModeSeconds: "0" }}
        schema={createBoardRequestSchema}
        call={(typed) => ({ path: "/managed-boards", body: { kind: typed.kind, subject: typed.kind === "subject" ? typed.subject || null : null, ...content(typed) } })}
        onDone={() => done(t("newBoard"))}
      />
      <ListOfPages pages={pages} label={t("boards")} empty={t("noBoards")}>
        {(board) => {
          const { id, version, kind, title, description, subject, slowModeSeconds, isHeldFirst, isOpen, members } = board;
          const name = shownIn(locale, title);
          return (
            <li key={id} className={commerce.item}>
              <p className={commerce.row}>
                <strong>{name}</strong>
                <StateBadge>{t(`boardKinds.${kind}`)}</StateBadge>
                {!isOpen && <StateBadge look="wait">{t("isClosed")}</StateBadge>}
                {isHeldFirst && <StateBadge look="wait">{t("isHeld")}</StateBadge>}
              </p>
              {description && <p>{shownIn(locale, description)}</p>}
              <p className={commerce.note}>{[subject && subjects.nameOf(subject), kind === "group" && t("members", { count: members }), wait(slowModeSeconds)].filter(Boolean).join(" · ")}</p>
              <Action
                id={`board ${id}`}
                label={t("changeBoard")}
                named={name}
                fields={[...fields(slowModeSeconds), { name: "isOpen", label: t("open"), help: t("openHelp"), kind: "yesNo" }]}
                start={{
                  "title.en": title.en,
                  "title.zh-HK": title["zh-HK"],
                  "description.en": description?.en ?? "",
                  "description.zh-HK": description?.["zh-HK"] ?? "",
                  slowModeSeconds: String(slowModeSeconds),
                  isHeldFirst: isHeldFirst ? "yes" : "no",
                  isOpen: isOpen ? "yes" : "no",
                }}
                schema={saveBoardRequestSchema}
                call={(typed) => ({ method: "PUT", path: `/managed-boards/${encodeURIComponent(id)}`, body: { version, ...content(typed), isOpen: typed.isOpen === "yes" } })}
                onDone={() => done(name)}
                onOutdated={() => void pages.reload()}
              />
            </li>
          );
        }}
      </ListOfPages>
    </div>
  );
}
