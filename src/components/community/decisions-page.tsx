"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { appealRequestSchema, blocksResponseSchema, communityProfileSchema, decisionsResponseSchema, type CommunityProfile } from "../../contracts/community";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Action } from "../operations/action";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { PostText } from "./post-text";
import { ProfileForm } from "./profile-form";

/** P23. What only the person sees: their name here, whom they blocked, and what moderators decided about their posts. */
export function CommunityDecisionsPage() {
  return useWorkspaceViewer() ? <Mine /> : null;
}

function Mine() {
  const t = useTranslations("community");
  const locale = useLocale();
  const { data: profile, failure, reload } = useOwn("/community/profile", communityProfileSchema);
  return (
    <PageFrame title={t("yours")} intro={t("yoursIntro")} back={{ href: destinationPath(locale, "student", "community"), label: t("title") }} isLoading={!profile && !failure} failure={failure} onRetry={() => void reload()}>
      {profile && (
        <>
          <OwnName profile={profile} reload={() => void reload()} />
          <Decisions />
          <Blocks />
        </>
      )}
    </PageFrame>
  );
}

function OwnName({ profile, reload }: { profile: CommunityProfile; reload: () => void }) {
  const t = useTranslations("community");
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const [said, setSaid] = useState("");
  const { pseudonym, canRenameFrom, guidelinesVersion } = profile;
  return (
    <Section title={t("name")}>
      <p>{pseudonym ? t("nameNow", { name: pseudonym }) : t("noName")}</p>
      <Said>{said}</Said>
      {guidelinesVersion === 0 ? (
        <p>{t("closed")}</p>
      ) : canRenameFrom ? (
        <p className={commerce.note}>{t("renameFrom", { time: shownMoment(locale, canRenameFrom) })}</p>
      ) : isOpen ? (
        <ProfileForm
          profile={profile}
          onSaved={() => {
            setIsOpen(false);
            setSaid(t("nameSaved"));
            reload();
          }}
        />
      ) : (
        <div>
          <Button variant="outline" onPress={() => setIsOpen(true)}>
            {t(pseudonym ? "changeName" : "chooseName")}
          </Button>
        </div>
      )}
    </Section>
  );
}

function Decisions() {
  const t = useTranslations("community");
  const locale = useLocale();
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  return (
    <Section title={t("decisions")}>
      <p className={commerce.note}>
        {t("decisionsHelp")}{" "}
        <Link href={linkedPagePath(locale, "policy", { policy: "community" })}>{t("readGuidelines")}</Link>
      </p>
      <Said>{said}</Said>
      <OwnList key={round} path="/community/decisions" reply={decisionsResponseSchema} label={t("decisions")} empty={<p>{t("noDecisions")}</p>}>
        {({ id, kind, reason, at, until, body, appeal, canAppealUntil }) => (
          <li key={id} className={commerce.item}>
            <strong>{t(`decision.${kind}`)}</strong>
            <p>
              {t("because", { reason: t(`reasons.${reason}`) })}
              {until && ` ${t("lastsUntil", { time: shownMoment(locale, until) })}`}
            </p>
            <span className={commerce.note}>{shownMoment(locale, at)}</span>
            {body && (
              <blockquote>
                <PostText text={body} />
              </blockquote>
            )}
            {appeal !== "none" && <StateBadge look={appeal === "overturned" ? "good" : appeal === "waiting" ? "wait" : undefined}>{t(`appeal.${appeal}`)}</StateBadge>}
            {appeal === "none" && canAppealUntil && (
              <Action
                id={`appeal ${id}`}
                label={t("appealAction")}
                intro={t("appealHelp", { time: shownMoment(locale, canAppealUntil) })}
                fields={[{ name: "message", label: t("appealMessage"), kind: "long", max: 2000 }]}
                schema={appealRequestSchema}
                call={({ message }) => ({ path: `/community/decisions/${id}/appeal`, body: { message } })}
                onDone={() => {
                  setSaid(t("appealSent"));
                  setRound((count) => count + 1);
                }}
                onOutdated={() => setRound((count) => count + 1)}
              />
            )}
          </li>
        )}
      </OwnList>
    </Section>
  );
}

function Blocks() {
  const t = useTranslations("community");
  const locale = useLocale();
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  return (
    <Section title={t("blocks")}>
      <p className={commerce.note}>{t("blocksHelp")}</p>
      <Said>{said}</Said>
      <OwnList key={round} path="/community/blocks" reply={blocksResponseSchema} label={t("blocks")} empty={<p>{t("noBlocks")}</p>}>
        {({ authorId, name, blockedAt }) => (
          <li key={authorId} className={commerce.item}>
            <strong>{name}</strong>
            <span className={commerce.note}>{shownMoment(locale, blockedAt)}</span>
            <Action
              id={`unblock ${authorId}`}
              label={t("unblock")}
              named={name}
              call={() => ({ method: "PUT", path: `/community/blocks/${encodeURIComponent(authorId)}`, body: { isBlocked: false } })}
              onDone={() => {
                setSaid(t("unblocked", { name }));
                setRound((count) => count + 1);
              }}
            />
          </li>
        )}
      </OwnList>
    </Section>
  );
}
