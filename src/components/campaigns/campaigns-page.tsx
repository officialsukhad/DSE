"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { campaignSchema, campaignsResponseSchema, campaignStates, createCampaignRequestSchema, type Campaign } from "../../contracts/campaigns";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";
import { campaignPath } from "./banners-page";

type Workspace = "admin" | "marketing";
export const campaignLooks = { draft: undefined, scheduled: "wait", running: "good", paused: "wait", ended: undefined } as const;

/** The days of a campaign in words. */
export function useDays() {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  return ({ startsAt, endsAt }: Pick<Campaign, "startsAt" | "endsAt">) =>
    startsAt ? t("days", { from: shownDay(locale, startsAt), to: endsAt ? shownDay(locale, endsAt) : t("noEnd") }) : t("noDays");
}

export function CampaignsPage({ workspace }: { workspace: Workspace }) {
  return (
    <NeedsPermission anyOf={["campaign.manage"]}>
      <Campaigns workspace={workspace} />
    </NeedsPermission>
  );
}

function Campaigns({ workspace }: { workspace: Workspace }) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const router = useRouter();
  const daysOf = useDays();
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <Said>{said}</Said>
      <Action
        id="new campaign"
        label={t("new")}
        intro={t("newHelp")}
        variant="primary"
        fields={[{ name: "name", label: t("name"), help: t("nameHelp"), max: 100 }]}
        schema={createCampaignRequestSchema}
        reply={campaignSchema}
        call={({ name }) => ({
          path: "/campaigns",
          body: { name, startsAt: null, endsAt: null, audience: { who: "everyone", forms: [], subjects: [], hasCourseIds: [], lacksCourseIds: [] }, showsPerDay: 3, couponId: null },
        })}
        onDone={({ id, name }) => {
          setSaid(t("made", { name }));
          router.push(campaignPath(locale, workspace, id));
        }}
      />
      <StaffList path="/campaigns" reply={campaignsResponseSchema} label={t("title")} empty={t("none")} choices={[{ key: "state", label: t("state"), options: campaignStates.map((id) => ({ id, label: t(`states.${id}`) })) }]}>
        {(campaign) => (
          <li key={campaign.id} className={commerce.item}>
            <p className={commerce.row}>
              <Link href={campaignPath(locale, workspace, campaign.id)}>{campaign.name}</Link>
              <StateBadge look={campaignLooks[campaign.state]}>{t(`states.${campaign.state}`)}</StateBadge>
            </p>
            <p className={commerce.note}>{daysOf(campaign)}</p>
            <p className={commerce.note}>{[t("bannerCount", { count: campaign.banners }), t("shownCount", { count: campaign.shown }), t("pressedCount", { count: campaign.pressed })].join(" · ")}</p>
          </li>
        )}
      </StaffList>
    </PageFrame>
  );
}
