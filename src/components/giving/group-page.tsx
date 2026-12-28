"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { courseGroupSchema, groupMembersResponseSchema, inviteMembersRequestSchema, removeMemberRequestSchema, type CourseGroup, type GroupMember } from "../../contracts/group-orders";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownList, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { errorsOfReply } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { emailsTyped } from "./emails-typed";
import { groupLooks } from "./own-giving";

const mostAtOnce = 100;
const memberLooks = { waiting: "wait", accepted: "good", declined: undefined, expired: undefined, withdrawn: undefined } as const;

/** Who has a place. The person who runs a group never sees how anyone learns. */
export function GroupPage({ groupId }: { groupId: string }) {
  if (!useWorkspaceViewer()) return null;
  return <Group path={`/course-groups/${encodeURIComponent(groupId)}`} />;
}

function Group({ path }: { path: `/${string}` }) {
  const t = useTranslations("giving");
  const orders = useTranslations("orders");
  const locale = useLocale();
  const { data: group, failure, reload, set } = useOwn(path, courseGroupSchema);
  const members = useOwnPages<GroupMember>(`${path}/members`, groupMembersResponseSchema);
  const [said, setSaid] = useState("");
  const again = () => {
    void reload();
    void members.reload();
  };
  const days = group && [group.startsOn && t("from", { day: shownDay(locale, momentOf(group.startsOn)) }), group.endsOn && t("to", { day: shownDay(locale, momentOf(group.endsOn)) }), group.acceptBy && t("until", { day: shownDay(locale, momentOf(group.acceptBy)) })].filter(Boolean).join(" · ");
  return (
    <PageFrame title={group?.name ?? t("groups")} back={{ href: destinationPath(locale, "student", "purchases"), label: orders("title") }} isLoading={!group && !failure} failure={group ? null : failure} onRetry={again}>
      {group && (
        <>
          <p className={commerce.row}>
            <StateBadge look={groupLooks[group.state]}>{t(`groupStates.${group.state}`)}</StateBadge>
            <span>{t("used", { used: group.used, places: group.places })}</span>
          </p>
          <p>{shownList(locale, group.courses.map(({ title }) => shownIn(locale, title)))}</p>
          {days && <p className={commerce.note}>{days}</p>}
          <Said>{said}</Said>
          {group.canInvite ? (
            <Invite
              group={group}
              path={path}
              onInvited={(next, count) => {
                set(next);
                setSaid(t("invited", { count }));
                void members.reload();
              }}
              reload={again}
            />
          ) : (
            <p>{t(group.state === "awaitingPayment" ? "inviteLater" : "inviteNoMore")}</p>
          )}
          <Section title={t("members")}>
            <p>{t("membersHelp")}</p>
            <ListOfPages pages={members} label={t("members")} empty={<p>{t("noMembers")}</p>}>
              {({ id, version, email, state, invitedAt, canRemove }) => (
                <li key={id} className={commerce.item}>
                  <div className={commerce.itemHead}>
                    <span className={commerce.words}>{email}</span>
                    <StateBadge look={memberLooks[state]}>{t(`memberStates.${state}`)}</StateBadge>
                  </div>
                  <p className={commerce.note}>{t("invitedAt", { time: shownMoment(locale, invitedAt) })}</p>
                  {canRemove && (
                    <Action
                      id={`remove member ${id}`}
                      label={t("remove")}
                      named={email}
                      intro={t("removeHelp")}
                      schema={removeMemberRequestSchema}
                      call={() => ({ path: `${path}/members/${encodeURIComponent(id)}/remove`, body: { version } })}
                      onDone={() => {
                        setSaid(t("removed"));
                        again();
                      }}
                      onOutdated={again}
                    />
                  )}
                </li>
              )}
            </ListOfPages>
          </Section>
        </>
      )}
    </PageFrame>
  );
}

function Invite({ group: { id, version, places, used }, path, onInvited, reload }: { group: CourseGroup; path: `/${string}`; onInvited: (next: CourseGroup, count: number) => void; reload: () => void }) {
  const t = useTranslations("giving");
  const all = useTranslations();
  const { values, change, reset } = useFormDraft(`invite ${id}`, { emails: "" });
  // One object for each try. A new one at every letter would bring the error back while someone corrects it.
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isOutdated, setIsOutdated] = useState(false);
  const { send, failure, setFailure, isPending, waitSeconds } = useRequest();
  const left = places - used;
  const invite = async () => {
    setIsOutdated(false);
    const { emails, wrong } = emailsTyped(values.emails);
    const body = { version, emails };
    const words =
      wrong.length > 0 ? t("wrongEmails", { list: wrong.slice(0, 5).join(", ") }) : emails.length === 0 ? all("form.required") : emails.length > left ? t("tooFew", { count: left }) : emails.length > mostAtOnce ? t("atOnce", { maximum: mostAtOnce }) : inviteMembersRequestSchema.safeParse(body).success ? "" : all("form.invalidFormat");
    setErrors(words ? { emails: words } : {});
    if (words) return;
    const result = await send({ method: "POST", path: `${path}/members`, body, reply: courseGroupSchema, isKeyed: true });
    if (result?.ok) {
      reset();
      return onInvited(result.data, emails.length);
    }
    // The server counts the places again, and may know of fewer. Each address was checked above, so what is left is their own.
    if (result?.failure.code === "VALIDATION_FAILED") {
      const wrong = result.failure.fields.find(({ path }) => path === "emails");
      setErrors(wrong ? { emails: wrong.code === "OUT_OF_RANGE" ? t("tooFew", { count: wrong.max }) : t("ownPlace") } : errorsOfReply(all, result.failure.fields));
      return reload();
    }
    // Someone else may have used the places since.
    if (result && ["CONFLICT", "ACTION_FORBIDDEN"].includes(result.failure.code)) {
      setFailure(null);
      setIsOutdated(true);
      reload();
    }
  };
  return (
    <Section title={t("invite")}>
      {isOutdated && <p role="alert">{all("shared.changedElsewhere")}</p>}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void invite();
        }}
      >
        <TextField name="emails" label={t("emails")} help={t("emailsHelp", { count: left })} rows={5} autoComplete="off" value={values.emails} onChange={(emails) => change({ emails })} />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={left === 0 || waitSeconds > 0}>
            {t("sendInvitations")}
          </Button>
        </div>
      </Form>
    </Section>
  );
}
