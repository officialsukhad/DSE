"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { answerInvitationRequestSchema, courseInvitationsResponseSchema, type CourseInvitation } from "../../contracts/group-orders";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownList } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Confirm, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { useOffers } from "../offers/offers";
import { shownIn } from "../publishing/form-values";
import { StillArriving } from "../states/in-order";

type InvitationsProps = { onAccepted: () => void };

/** Courses that someone else paid for. It says nothing while gifts, groups and licences are off, or when nothing waits. */
export function CourseInvitations({ onAccepted }: InvitationsProps) {
  const { gifts, groups, schoolLicences, isKnown, failure } = useOffers();
  if (!isKnown && !failure) return <StillArriving />;
  return gifts || groups || schoolLicences ? <Waiting onAccepted={onAccepted} /> : null;
}

function Waiting({ onAccepted }: InvitationsProps) {
  const t = useTranslations("giving");
  const all = useTranslations("action");
  const buying = useTranslations("buying");
  const { items, isLoaded, failure, reload, hasMore, showMore } = useOwnPages<CourseInvitation>("/course-invitations", courseInvitationsResponseSchema);
  const [said, setSaid] = useState("");
  const open = items.filter(({ state }) => state === "waiting");
  if (!isLoaded) {
    return failure ? (
      <p className={commerce.row}>
        <span role="alert">{t("invitationsFailed")}</span>
        <Button variant="outline" onPress={() => void reload()}>
          {all("tryAgain")}
        </Button>
      </p>
    ) : (
      <StillArriving />
    );
  }
  return (
    <>
      <Said>{said}</Said>
      {open.length > 0 && (
        <Section title={t("invitations")}>
          <ul aria-label={t("invitations")} className={commerce.list}>
            {open.map((invitation) => (
              <Invitation
                key={invitation.id}
                invitation={invitation}
                onAnswered={(names, isAccepted) => {
                  setSaid(isAccepted ? t("accepted", { names }) : t("declined"));
                  void reload();
                  if (isAccepted) onAccepted();
                }}
                reload={() => void reload()}
              />
            ))}
          </ul>
          {hasMore && (
            <div>
              <Button variant="outline" onPress={() => void showMore()}>
                {buying("more")}
              </Button>
            </div>
          )}
        </Section>
      )}
    </>
  );
}

type InvitationProps = { invitation: CourseInvitation; onAnswered: (names: string, isAccepted: boolean) => void; reload: () => void };

function Invitation({ invitation: { id, version, kind, from, message, courses, accessDays, endsOn, acceptBy, alreadyHasIt }, onAnswered, reload }: InvitationProps) {
  const t = useTranslations("giving");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const names = shownList(locale, courses.map(({ title }) => shownIn(locale, title)));
  const answer = async (one: "accept" | "decline") => {
    const body = answerInvitationRequestSchema.parse({ version, answer: one });
    const result = await send({ method: "POST", path: `/course-invitations/${encodeURIComponent(id)}/answer`, body, isKeyed: true });
    if (result?.ok) onAnswered(names, one === "accept");
    else if (result && ["CONFLICT", "NOT_FOUND"].includes(result.failure.code)) reload();
  };
  return (
    <li className={commerce.item}>
      <p className={commerce.name}>{names}</p>
      <p>{t(`invitationFrom.${kind}`, { name: from })}</p>
      {message && <blockquote className={commerce.words}>{message}</blockquote>}
      <p>{endsOn ? t("open", { day: shownDay(locale, momentOf(endsOn)) }) : t("access", { count: accessDays ?? 0 })}</p>
      {alreadyHasIt && <p>{t("alreadyHasIt")}</p>}
      <p className={commerce.note}>{t("acceptBy", { day: shownDay(locale, momentOf(acceptBy)) })}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div className={commerce.row}>
        <Button variant="primary" aria-label={`${t("accept")}: ${names}`} isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void answer("accept")}>
          {t("accept")}
        </Button>
        <Confirm label={t("decline")} named={names} question={t("declineQuestion")} yes={t("declineYes")} no={t("goBack")} isBusy={isPending} onYes={() => void answer("decline")} />
      </div>
    </li>
  );
}
