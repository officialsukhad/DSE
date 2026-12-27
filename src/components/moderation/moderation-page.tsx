"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { caseKinds, moderationCasesResponseSchema, type ModerationCase } from "../../contracts/community";
import { linkedPagePath } from "../../contracts/routes";
import { shownIn } from "../publishing/form-values";
import { shownList, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Tabs } from "../controls/tabs";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { ManagedBoards } from "./managed-boards";

/** P31a. What moderators have to look at, and the boards. */
export function ModerationPage({ workspace }: { workspace: "admin" | "support" }) {
  const t = useTranslations("moderation");
  const permissions = useWorkspaceViewer()?.permissions;
  const cases = <Cases workspace={workspace} />;
  return (
    <NeedsPermission anyOf={["community.moderate"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        {permissions?.includes("community.manage") ? (
          <Tabs
            label={t("views")}
            items={[
              { id: "cases", label: t("cases"), content: <div className={commerce.stack}>{cases}</div> },
              { id: "boards", label: t("boards"), content: <ManagedBoards /> },
            ]}
          />
        ) : (
          cases
        )}
      </PageFrame>
    </NeedsPermission>
  );
}

function Cases({ workspace }: { workspace: "admin" | "support" }) {
  const t = useTranslations("moderation");
  const all = useTranslations("community");
  const locale = useLocale();
  return (
    <StaffList
      path="/moderation-cases"
      reply={moderationCasesResponseSchema}
      label={t("cases")}
      empty={t("none")}
      choices={[
        { key: "state", label: t("state"), unchosen: t("states.open"), options: [{ id: "closed", label: t("states.closed") }] },
        { key: "kind", label: t("kind"), options: caseKinds.map((id) => ({ id, label: t(`kinds.${id}`) })) },
      ]}
    >
      {(item) => (
        <li key={item.id} className={commerce.item}>
          <p className={commerce.row}>
            <Link href={linkedPagePath(locale, workspace === "admin" ? "adminModerationCase" : "supportModerationCase", { caseId: item.id })} className={commerce.name}>
              {item.threadTitle}
            </Link>
            <CaseKind item={item} />
          </p>
          <p className={commerce.words}>{item.excerpt}</p>
          <p className={commerce.note}>
            {[shownIn(locale, item.boardTitle), item.reasons.length > 0 && shownList(locale, item.reasons.map((reason) => all(`reasons.${reason}`))), item.reports > 0 && t("reports", { count: item.reports }), t("since", { time: shownMoment(locale, item.createdAt) })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </li>
      )}
    </StaffList>
  );
}

/** Danger is said in words first, because it is looked at before everything else. */
export function CaseKind({ item: { kind, state, reasons } }: { item: Pick<ModerationCase, "kind" | "state" | "reasons"> }) {
  const t = useTranslations("moderation");
  return (
    <>
      {reasons.includes("unsafe") && state === "open" && <StateBadge look="wait">{t("urgent")}</StateBadge>}
      <StateBadge>{t(`kinds.${kind}`)}</StateBadge>
      {state === "closed" && <StateBadge look="good">{t("states.closed")}</StateBadge>}
    </>
  );
}
