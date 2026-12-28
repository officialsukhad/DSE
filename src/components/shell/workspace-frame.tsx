"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { destinationPath, linkedPagePath, type SignedInWorkspace } from "../../contracts/routes";
import type { Viewer } from "../../contracts/viewer";
import { useAssistant } from "../assistant/assistant";
import { Button } from "../controls/button";
import { Menu } from "../controls/menu";
import { failureWording } from "../identity/failure-wording";
import { firstPage } from "../identity/place";
import { viewerResource } from "../identity/resource";
import { useSignedIn } from "../identity/use-place";
import { useOffers } from "../offers/offers";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import { MenuDrawer } from "./menu-drawer";
import { withoutEntries, type MenuGroup } from "./menu-entries";
import { MenuList } from "./menu-list";
import styles from "./workspace-frame.module.css";

type WorkspaceFrameProps = { workspace: SignedInWorkspace; groups: readonly MenuGroup[]; children: ReactNode };

const WorkspaceViewer = createContext<Viewer | null>(null);
/** Who is looking at a workspace page. Null until that is known. */
export const useWorkspaceViewer = () => useContext(WorkspaceViewer);

/**
 * A workspace's menu beside its page, for people who have that workspace.
 * It decides what to show, never what is allowed: the server checks every request again.
 */
export function WorkspaceFrame({ workspace, groups: allGroups, children }: WorkspaceFrameProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { viewer, failure, isLoading } = useSignedIn();
  const hasAi = workspace === "student" || workspace === "tutor";
  const { data: ai } = useAssistant(hasAi && viewer !== null);
  const { subscriptions, gifts, groups: places, schoolLicences } = useOffers((workspace === "admin" || workspace === "finance") && viewer !== null);
  // A page that can be switched off is in the menu only while it is on.
  const groups = withoutEntries(allGroups, [...(ai && ai.tutor.state !== "off" ? [] : ["aiTutor" as const]), ...(ai && ai.drafts.state !== "off" ? [] : ["aiTeachingAssistant" as const]), ...(subscriptions ? [] : ["subscriptions" as const]), ...(gifts || places || schoolLicences ? [] : ["groupOrders" as const])]);
  const name = t(`workspace.${workspace}`);
  const menuTitle = t("workspacePage.menu", { workspace: name });

  if (viewer && !viewer.workspaces.includes(workspace)) {
    const hasOther = viewer.workspaces.length > 0;
    return (
      <StateMessage
        kind="unavailable"
        isPage
        title={t(hasOther ? "error.forbidden.title" : "account.noWorkspaceTitle")}
        message={t(hasOther ? "error.forbidden.message" : "account.noWorkspace")}
        actions={
          <Link href={hasOther ? firstPage(viewer, locale) : linkedPagePath(locale, "account")}>
            {hasOther ? t("workspacePage.open", { workspace: t(`workspace.${viewer.workspaces[0]!}`) }) : t("account.title")}
          </Link>
        }
      />
    );
  }
  const others = viewer?.workspaces.filter((other) => other !== workspace) ?? [];
  return (
    <Loading isLoading={isLoading} label={t("a11y.loadingContent")} placeholder={<Skeleton height="24rem" />}>
      {failure ? (
        <StateMessage
          kind="error"
          isPage
          {...failureWording(t, failure)}
          actions={
            <Button variant="outline" onPress={() => void viewerResource.load()}>
              {t("action.tryAgain")}
            </Button>
          }
        />
      ) : (
        <div className={styles.frame}>
          <div className={styles.side}>
            <div className={styles.name}>
              <span className={styles.drawer}>
                <MenuDrawer groups={groups} labels={{ title: menuTitle, open: menuTitle, close: t("a11y.closeMenu") }} />
              </span>
              <strong>{name}</strong>
              {others.length > 0 && (
                <Menu
                  trigger={<Button variant="outline">{t("workspacePage.switch")}</Button>}
                  items={others.map((other) => ({
                    id: other,
                    label: t(`workspace.${other}`),
                    href: destinationPath(locale, other, "home"),
                  }))}
                />
              )}
            </div>
            <nav aria-label={menuTitle} className={styles.menu}>
              <MenuList groups={groups} layout="column" />
            </nav>
          </div>
          <div className={styles.page}>
            <WorkspaceViewer value={viewer}>{children}</WorkspaceViewer>
          </div>
        </div>
      )}
    </Loading>
  );
}
