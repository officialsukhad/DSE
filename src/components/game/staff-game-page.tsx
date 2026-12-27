"use client";

import { useTranslations } from "next-intl";
import commerce from "../commerce/commerce.module.css";
import { PageFrame } from "../commerce/parts";
import { Tabs } from "../controls/tabs";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { GameCalendar } from "./game-calendar";
import { GameQuestions } from "./game-questions";
import { OfferQuestions } from "./offer-questions";

/**
 * P09a. A tutor offers questions and writes their hints. Content editors plan the days as well, and they or a Super admin
 * approve. Nobody decides about their own question.
 */
export function StaffGamePage({ workspace }: { workspace: "tutor" | "content" | "admin" }) {
  const t = useTranslations("staffGame");
  const canEdit = useWorkspaceViewer()?.permissions.includes("game.edit") ?? false;
  const questions = <GameQuestions workspace={workspace} />;
  const items = [
    { id: "questions", label: t(workspace === "tutor" ? "mine" : "questions"), content: <div className={commerce.stack}>{questions}</div> },
    ...(workspace === "tutor" ? [{ id: "offer", label: t("offerTab"), content: <OfferQuestions /> }] : []),
    ...(workspace === "content" && canEdit ? [{ id: "calendar", label: t("calendar"), content: <GameCalendar /> }] : []),
  ];
  return (
    <NeedsPermission anyOf={["game.edit", "game.approve"]}>
      <PageFrame title={t("title")} intro={t(workspace === "tutor" ? "tutorIntro" : "intro")} isWide>
        {items.length > 1 ? <Tabs label={t("views")} items={items} /> : questions}
      </PageFrame>
    </NeedsPermission>
  );
}
