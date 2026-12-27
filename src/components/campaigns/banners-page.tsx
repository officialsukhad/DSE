"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { managedBannersResponseSchema, type ManagedBanner } from "../../contracts/campaigns";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Button } from "../controls/button";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { BannerForm, BannerPreviews, usePictures, type Pictures } from "./banner-form";
import { targetPath } from "./target-path";

type Workspace = "admin" | "marketing" | "content";
export const campaignPath = (locale: Parameters<typeof linkedPagePath>[0], workspace: "admin" | "marketing", campaignId: string) =>
  linkedPagePath(locale, workspace === "admin" ? "adminCampaign" : "marketingCampaign", { campaignId });

/** Every banner. A new one is made in its campaign. */
export function BannersPage({ workspace }: { workspace: Workspace }) {
  return (
    <NeedsPermission anyOf={["banner.manage"]}>
      <Banners workspace={workspace} />
    </NeedsPermission>
  );
}

function Banners({ workspace }: { workspace: Workspace }) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const pictures = usePictures();
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const again = () => setRound((count) => count + 1);
  const canOpen = useWorkspaceViewer()?.permissions.includes("campaign.manage") && workspace !== "content";
  return (
    <PageFrame title={t("banners")} intro={t("bannersIntro")} isWide>
      <Said>{said}</Said>
      {canOpen ? (
        <p>
          {t("newInCampaign")} <Link href={destinationPath(locale, workspace, "campaigns")}>{t("title")}</Link>
        </p>
      ) : (
        <p>{t("newByMarketing")}</p>
      )}
      <StaffList
        key={round}
        path="/managed-banners"
        reply={managedBannersResponseSchema}
        label={t("banners")}
        empty={t("noBanners")}
        choices={[{ key: "archived", label: t("show"), unchosen: t("inUse"), options: [{ id: "true", label: t("archivedOnes") }] }]}
      >
        {(banner) => (
          <BannerCard
            key={banner.id}
            banner={banner}
            pictures={pictures}
            {...(canOpen && { campaignHref: campaignPath(locale, workspace, banner.campaignId) })}
            onOutdated={again}
            onSaved={() => {
              setSaid(t("bannerSaved"));
              again();
            }}
          />
        )}
      </StaffList>
    </PageFrame>
  );
}

type BannerCardProps = { banner: ManagedBanner; pictures: Pictures; campaignHref?: string; isOpen?: boolean; canEdit?: boolean; onSaved: () => void; onOutdated: () => void };

export function BannerCard({ banner, pictures, campaignHref, isOpen = false, canEdit = true, onSaved, onOutdated }: BannerCardProps) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const [isEditing, setIsEditing] = useState(false);
  const { place, priority, title, target, archived, shown, pressed, campaignId } = banner;
  const name = shownIn(locale, title);
  const href = targetPath(locale, target);
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{name}</strong>
        <StateBadge>{t(`places.${place}`)}</StateBadge>
        {archived && <StateBadge look="wait">{t("isArchived")}</StateBadge>}
      </p>
      <p className={commerce.note}>{[t("priorityIs", { priority }), t("shownCount", { count: shown }), t("pressedCount", { count: pressed })].join(" · ")}</p>
      <p>
        {t("leadsTo")}: {href ? <Link href={href}>{t(`targets.${target.kind}`)}</Link> : t("targets.none")}
      </p>
      {campaignHref && (
        <p>
          <Link href={campaignHref} aria-label={`${t("openCampaign")}: ${name}`}>
            {t("openCampaign")}
          </Link>
        </p>
      )}
      {isEditing ? (
        <BannerForm
          banner={banner}
          campaignId={campaignId}
          pictures={pictures}
          onOutdated={onOutdated}
          onClose={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            onSaved();
          }}
        />
      ) : (
        <>
          <details className={commerce.fold} open={isOpen}>
            <summary>{t("looks")}</summary>
            <BannerPreviews banner={banner} pictures={pictures} />
          </details>
          {canEdit && (
            <div>
              <Button variant="outline" aria-label={`${t("edit")}: ${name}`} onPress={() => setIsEditing(true)}>
                {t("edit")}
              </Button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
