"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import {
  audienceSchema,
  campaignActionRequestSchema,
  campaignSchema,
  createBannerRequestSchema,
  createCampaignRequestSchema,
  managedBannerSchema,
  managedBannersResponseSchema,
  saveCampaignRequestSchema,
  type Audience,
  type Campaign,
  type ManagedBanner,
} from "../../contracts/campaigns";
import { coursesResponseSchema, forms } from "../../contracts/catalogue";
import { couponsResponseSchema } from "../../contracts/commerce-staff";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { Failure } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { cleanWords } from "../learning/words";
import { Facts } from "../library/video-usage-page";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { useSubjects } from "../planning/use-subjects";
import { PickSeveral } from "../publishing/fields";
import { momentOf, momentText } from "../publishing/form-values";
import { focusField } from "../publishing/problem-list";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";
import { BannerForm, usePictures } from "./banner-form";
import { BannerCard, campaignPath } from "./banners-page";
import { campaignLooks, useDays } from "./campaigns-page";

type Workspace = "admin" | "marketing";
type CampaignPageProps = { workspace: Workspace; campaignId: string };

export function CampaignPage(props: CampaignPageProps) {
  return (
    <NeedsPermission anyOf={["campaign.manage"]}>
      <OneCampaign key={props.campaignId} {...props} />
    </NeedsPermission>
  );
}

function OneCampaign({ workspace, campaignId }: CampaignPageProps) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const path = `/campaigns/${encodeURIComponent(campaignId)}` as const;
  const { data: campaign, failure, reload, set } = useOwn(path, campaignSchema);
  const banners = useOwnPages<ManagedBanner>(withQuery("/managed-banners", { campaignId }), managedBannersResponseSchema);
  const pictures = usePictures();
  const daysOf = useDays();
  const [said, setSaid] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const bannerSaved = () => {
    setIsAdding(false);
    setSaid(t("bannerSaved"));
    void banners.reload();
    void reload();
  };
  const isOver = campaign?.state === "ended";
  return (
    <PageFrame
      title={campaign?.name ?? t("campaign")}
      intro={
        campaign && (
          <p className={commerce.row}>
            <StateBadge look={campaignLooks[campaign.state]}>{t(`states.${campaign.state}`)}</StateBadge>
            {daysOf(campaign)}
          </p>
        )
      }
      back={{ href: destinationPath(locale, workspace, "campaigns"), label: t("title") }}
      isWide
      isLoading={!campaign && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {campaign && (
        <>
          <Said>{said}</Said>
          <Section title={t("figures")}>
            <Facts
              facts={[
                [t("shown"), String(campaign.shown)],
                [t("pressed"), String(campaign.pressed)],
                [t("orders"), campaign.orders === null ? t("nothingPressed") : String(campaign.orders)],
                [t("revenue"), campaign.revenueCents === null ? t("nothingPressed") : shownCents(locale, campaign.revenueCents)],
              ]}
            />
            <p className={commerce.note}>{t("figuresHelp")}</p>
          </Section>
          <Section title={t("banners")}>
            <p>{t("bannersHelp")}</p>
            <ListOfPages pages={banners} label={t("banners")} empty={t("noBannersYet")}>
              {(banner) => <BannerCard key={banner.id} banner={banner} pictures={pictures} isOpen canEdit={!isOver} onSaved={bannerSaved} onOutdated={() => void banners.reload()} />}
            </ListOfPages>
            {!isOver &&
              (isAdding ? (
                <BannerForm banner={null} campaignId={campaignId} pictures={pictures} onSaved={bannerSaved} onOutdated={() => undefined} onClose={() => setIsAdding(false)} />
              ) : (
                <div>
                  <Button variant="outline" onPress={() => setIsAdding(true)}>
                    {t("newBanner")}
                  </Button>
                </div>
              ))}
          </Section>
          <Section title={t("settings")}>
            {isOver ? (
              <p>{t("isOver")}</p>
            ) : (
              <CampaignForm
                campaign={campaign}
                path={path}
                onChange={setIsChanged}
                onOutdated={() => void reload()}
                onSaved={(next) => {
                  set(next);
                  setSaid(t("saved"));
                }}
              />
            )}
          </Section>
          <Section title={t("next")}>
            <CampaignActions
              campaign={campaign}
              path={path}
              isChanged={isChanged || isAdding}
              hasBanners={Boolean(banners.items?.length)}
              onOutdated={() => void reload()}
              onDone={(next, words) => {
                set(next);
                setSaid(words);
              }}
            />
            <CopyCampaign campaign={campaign} workspace={workspace} />
          </Section>
        </>
      )}
    </PageFrame>
  );
}

const whom = audienceSchema.shape.who.options;
const noCoupon = "-";

const formOf = ({ name, startsAt, endsAt, audience, showsPerDay, couponId }: Campaign) => ({
  name,
  startsAt: momentText(startsAt),
  endsAt: momentText(endsAt),
  audience,
  showsPerDay: String(showsPerDay),
  couponId,
});

type CampaignFormProps = { campaign: Campaign; path: `/${string}`; onChange: (isChanged: boolean) => void; onSaved: (campaign: Campaign) => void; onOutdated: () => void };

function CampaignForm({ campaign, path, onChange, onSaved, onOutdated }: CampaignFormProps) {
  const t = useTranslations("campaigns");
  const all = useTranslations();
  const locale = useLocale();
  const subjects = useSubjects();
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const coupons = useAll("/coupons", couponsResponseSchema);
  const work = useDraft(`campaign ${campaign.id}`, campaign.version, formOf(campaign));
  const { form, change, isChanged } = work;
  const [wasChanged, setWasChanged] = useState(false);
  if (wasChanged !== isChanged) {
    setWasChanged(isChanged);
    onChange(isChanged);
  }
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { audience } = form;
  const aim = (part: Partial<Audience>) => change({ audience: { ...audience, ...part } });
  const isChosen = audience.forms.length + audience.subjects.length + audience.hasCourseIds.length + audience.lacksCourseIds.length > 0;
  const save = async () => {
    const body = {
      version: campaign.version,
      name: cleanWords(form.name),
      startsAt: momentOf(form.startsAt),
      endsAt: momentOf(form.endsAt),
      audience,
      showsPerDay: wholeNumber(form.showsPerDay),
      couponId: form.couponId,
    };
    const checked = saveCampaignRequestSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    if (body.endsAt && (!body.startsAt || body.endsAt <= body.startsAt)) wrong.endsAt = t("endsLater");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({ method: "PUT", path, body, reply: campaignSchema });
    if (!result) return;
    if (result.ok) {
      work.saved(form, result.data.version);
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  const couponOptions = [{ id: noCoupon, label: t("noCoupon") }, ...(coupons.items ?? []).map(({ id, code, name }) => ({ id, label: `${code} · ${name}` }))];
  if (form.couponId && !couponOptions.some(({ id }) => id === form.couponId)) couponOptions.push({ id: form.couponId, label: t("chosenCoupon") });
  const courseChoices = courses.items?.map(({ id, title }) => ({ id, label: title })) ?? null;
  const daysOf = useDays();
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save }}
      errors={errors}
      label={t("save")}
      onSave={() => void save()}
      other={
        <p>
          {campaign.name} · {daysOf(campaign)} · {t(`who.${campaign.audience.who}`)}
        </p>
      }
    >
      <TextField name="name" label={t("name")} help={t("nameHelp")} maxLength={100} value={form.name} onChange={(name) => change({ name })} />
      <div className={commerce.fields}>
        <TextField name="startsAt" type="datetime-local" label={t("startsAt")} help={t("hongKongTime")} optional={all("form.optional")} value={form.startsAt} onChange={(startsAt) => change({ startsAt })} />
        <TextField name="endsAt" type="datetime-local" label={t("endsAt")} help={t("endsHelp")} optional={all("form.optional")} value={form.endsAt} onChange={(endsAt) => change({ endsAt })} />
      </div>
      <fieldset className={commerce.box}>
        <legend>{t("audience")}</legend>
        <Select name="audience.who" label={t("whoSees")} placeholder={all("shared.choose")} options={whom.map((id) => ({ id, label: t(`who.${id}`) }))} value={audience.who} onChange={(who) => aim({ who: who as Audience["who"], ...(who !== "students" && { forms: [], subjects: [], hasCourseIds: [], lacksCourseIds: [] }) })} />
        {audience.who === "students" ? (
          <>
            <CheckboxGroup label={t("forms")} help={t("formsHelp")} options={forms.map((id) => ({ id, label: t(`formNames.${id}`) }))} value={audience.forms} onChange={(chosen) => aim({ forms: forms.filter((one) => chosen.includes(one)) })} />
            <PickSeveral name="audience.subjects" label={t("subjects")} choices={subjects.with([])} hasFailed={subjects.hasFailed} maximum={12} value={audience.subjects} onChange={(chosen) => aim({ subjects: chosen })} />
            <PickSeveral name="audience.hasCourseIds" label={t("hasCourses")} choices={courseChoices} hasFailed={courses.hasFailed} maximum={20} value={audience.hasCourseIds} onChange={(chosen) => aim({ hasCourseIds: chosen })} />
            <PickSeveral name="audience.lacksCourseIds" label={t("lacksCourses")} choices={courseChoices} hasFailed={courses.hasFailed} maximum={20} value={audience.lacksCourseIds} onChange={(chosen) => aim({ lacksCourseIds: chosen })} />
            <p className={commerce.note}>{t(isChosen ? "chosenHelp" : "everyStudentHelp")}</p>
          </>
        ) : (
          <p className={commerce.note}>{t("chooseStudents")}</p>
        )}
        {errors.audience && <p role="alert">{errors.audience}</p>}
      </fieldset>
      <TextField name="showsPerDay" label={t("showsPerDay")} help={t("showsHelp")} inputMode="numeric" value={form.showsPerDay} onChange={(showsPerDay) => change({ showsPerDay })} />
      <Select name="couponId" label={t("coupon")} help={coupons.hasFailed ? t("noList") : t("couponHelp")} placeholder={t("noCoupon")} options={couponOptions} value={form.couponId ?? noCoupon} onChange={(id) => change({ couponId: id === noCoupon || id === null ? null : String(id) })} />
    </KeptForm>
  );
}

type CampaignActionsProps = { campaign: Campaign; path: `/${string}`; isChanged: boolean; hasBanners: boolean; onDone: (campaign: Campaign, words: string) => void; onOutdated: () => void };

function CampaignActions({ campaign, path, isChanged, hasBanners, onDone, onOutdated }: CampaignActionsProps) {
  const t = useTranslations("campaigns");
  const daysOf = useDays();
  const { id, version, actions, audience, name, startsAt } = campaign;
  /** The server says which part it refuses. These words say why. */
  const explain = (failure: Failure) => {
    if (failure.code !== "VALIDATION_FAILED") return undefined;
    const parts = failure.fields.map(({ path: field }) => field.split(".")[0]);
    if (parts.includes("audience")) return t("tooFew");
    if (parts.includes("startsAt") || parts.includes("endsAt")) return t("datesWrong");
    return parts.includes("target") || parts.includes("banners") ? t("targetWrong") : undefined;
  };
  if (actions.length === 0) return <p>{t("noActions")}</p>;
  const why = actions.includes("schedule") && (isChanged ? t("saveFirst") : !hasBanners ? t("bannerFirst") : !startsAt ? t("startFirst") : null);
  return (
    <>
      {why && <p>{why}</p>}
      {actions.map((action) => (
        <Action
          key={action}
          id={`campaign ${id} ${action}`}
          label={t(`actions.${action}`)}
          intro={
            action === "schedule" ? (
              <>
                <p>{t("scheduleHelp")}</p>
                <Facts facts={[[t("campaign"), name], [t("when"), daysOf(campaign)], [t("audience"), t(`who.${audience.who}`)]]} />
              </>
            ) : (
              t(`actionHelp.${action}`)
            )
          }
          isHeld={action !== "pause"}
          variant={action === "end" ? "outline" : "primary"}
          isDisabled={action === "schedule" && Boolean(why)}
          schema={campaignActionRequestSchema}
          reply={campaignSchema}
          call={() => ({ path: `${path}/actions`, body: { action, version } })}
          explain={explain}
          onOutdated={onOutdated}
          onDone={(next) => onDone(next, t(`actionDone.${action}`))}
        />
      ))}
    </>
  );
}

/** A new campaign with the same content and no days, then its banners one after the other. */
function CopyCampaign({ campaign, workspace }: { campaign: Campaign; workspace: Workspace }) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const request = useRequest();
  const banners = useAll(withQuery("/managed-banners", { campaignId: campaign.id }), managedBannersResponseSchema);
  const [copy, setCopy] = useState<{ id: string; name: string; copied: string[] } | null>(null);
  const left = banners.items?.filter(({ id }) => !copy?.copied.includes(id)) ?? null;
  const run = async () => {
    if (!left) return;
    let made = copy;
    if (!made) {
      const { name, audience, showsPerDay, couponId } = campaign;
      const body = createCampaignRequestSchema.parse({ name: t("copyName", { name }).slice(0, 100), startsAt: null, endsAt: null, audience, showsPerDay, couponId });
      const result = await request.send({ method: "POST", path: "/campaigns", body, reply: campaignSchema, isKeyed: true });
      if (!result?.ok) return;
      made = { id: result.data.id, name: result.data.name, copied: [] };
      setCopy(made);
    }
    for (const { id, place, priority, title, words, button, mediaId, phoneMediaId, target } of left) {
      const body = createBannerRequestSchema.parse({ campaignId: made.id, place, priority, title, words, button, mediaId, phoneMediaId, target });
      const result = await request.send({ method: "POST", path: "/managed-banners", body, reply: managedBannerSchema, isKeyed: true });
      if (!result?.ok) return;
      made = { ...made, copied: [...made.copied, id] };
      setCopy(made);
    }
  };
  const isDone = copy !== null && left?.length === 0;
  return (
    <div className={commerce.stack}>
      <Said>{isDone ? t("copied", { name: copy.name }) : ""}</Said>
      {copy && !isDone && !request.isPending && <p role="alert">{t("partlyCopied", { count: left?.length ?? 0 })}</p>}
      <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />
      {copy && (
        <p>
          <Link href={campaignPath(locale, workspace, copy.id)}>{t("openCopy")}</Link>
        </p>
      )}
      {!isDone && (
        <div>
          <Button variant="outline" isBusy={request.isPending} isDisabled={!left || request.waitSeconds > 0} onPress={() => void run()}>
            {t(copy ? "copyRest" : "copy")}
          </Button>
        </div>
      )}
      {banners.hasFailed && (
        <div>
          <p>{t("noList")}</p>
          <Button variant="outline" onPress={banners.reload}>
            {t("readAgain")}
          </Button>
        </div>
      )}
      {!isDone && <p className={commerce.note}>{t("copyHelp")}</p>}
    </div>
  );
}
