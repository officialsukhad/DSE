"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { learnersResponseSchema, maximumBulk, type LearnerSummary } from "../../contracts/operations";
import { linkedPagePath } from "../../contracts/routes";
import { shownDay } from "../catalogue/format";
import { ManagedCertificates } from "../certificates/managed-certificates";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Tabs } from "../controls/tabs";
import { useStore } from "../identity/store";
import { momentOf } from "../learning/time";
import { ExportForm } from "../operations/export-form";
import { NeedsPermission } from "../publishing/staff-frame";
import { AccessChange, LeaveOut, useCoursesOnSale } from "./access-change";
import { choose, chosenLearners, leaveOut } from "./chosen-learners";

/** P28b. Finding a student. Support finds only the students of tickets they have taken. */
export function LearnersPage({ workspace }: { workspace: "admin" | "support" }) {
  const t = useTranslations("learners");
  return (
    <NeedsPermission anyOf={["learner.view"]}>
      <PageFrame title={t("title")} intro={t(workspace === "admin" ? "intro" : "introSupport")} isWide>
        {workspace === "admin" ? <AdminViews /> : <Learners workspace="support" />}
      </PageFrame>
    </NeedsPermission>
  );
}

function AdminViews() {
  const t = useTranslations();
  const people = useStore(chosenLearners);
  const courses = useCoursesOnSale().options ?? [];
  return (
    <Tabs
      label={t("learners.views")}
      items={[
        { id: "find", label: t("learners.find"), content: <Learners workspace="admin" courses={courses} /> },
        { id: "together", label: t("learners.together", { count: people.length }), content: <Together /> },
        { id: "certificates", label: t("managedCertificates.title"), content: <ManagedCertificates /> },
        { id: "export", label: t("exports.title"), content: <ExportForm kinds={["learners", "enrolments"]} courses={courses} /> },
      ]}
    />
  );
}

function Learners({ workspace, courses }: { workspace: "admin" | "support"; courses?: readonly { id: string; label: string }[] }) {
  const t = useTranslations("learners");
  const chosen = useStore(chosenLearners);
  const isAdmin = workspace === "admin";
  return (
    <div className={commerce.stack}>
      <StaffList
        path="/learners"
        reply={learnersResponseSchema}
        label={t("list")}
        empty={t(isAdmin ? "none" : "noneSupport")}
        searchHelp={t("searchHelp")}
        shortestSearch={3}
        choices={[...(courses ? [{ key: "courseId", label: t("course"), options: courses }] : []), { key: "state", label: t("state"), options: (["active", "blocked"] as const).map((id) => ({ id, label: t(`states.${id}`) })) }]}
        {...(isAdmin && {
          above: (items: LearnerSummary[]) => (
            <div>
              <Button variant="outline" onPress={() => choose(items.map(asPerson))}>
                {t("chooseShown", { count: items.length })}
              </Button>
            </div>
          ),
        })}
      >
        {(learner) => <LearnerRow key={learner.id} learner={learner} workspace={workspace} {...(isAdmin && { isChosen: chosen.some(({ id }) => id === learner.id), isFull: chosen.length >= maximumBulk })} />}
      </StaffList>
    </div>
  );
}

const asPerson = ({ id, name, email }: LearnerSummary) => ({ id, name: name ?? email });

type LearnerRowProps = { learner: LearnerSummary; workspace: "admin" | "support"; isChosen?: boolean; isFull?: boolean };

export function LearnerRow({ learner, workspace, isChosen, isFull = false }: LearnerRowProps) {
  const t = useTranslations("learners");
  const locale = useLocale();
  const { id, name, email, state, joinedOn, courses } = learner;
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <Link href={linkedPagePath(locale, workspace === "admin" ? "adminLearner" : "supportLearner", { learnerId: id })} className={commerce.name}>
          {name ?? t("noName")}
        </Link>
        {state === "blocked" && <StateBadge look="wait">{t("states.blocked")}</StateBadge>}
      </p>
      <p className={commerce.note}>{[email, t("joined", { day: shownDay(locale, momentOf(joinedOn)) }), t("courses", { count: courses })].join(" · ")}</p>
      {isChosen !== undefined && <Checkbox label={t("choose", { name: name ?? email })} isSelected={isChosen} isDisabled={!isChosen && isFull} onChange={(isOn) => (isOn ? choose([asPerson(learner)]) : leaveOut(id))} />}
    </li>
  );
}

/** One change of access for everyone who was picked. */
function Together() {
  const t = useTranslations("learners");
  const people = useStore(chosenLearners);
  const [round, setRound] = useState(0);
  return (
    <div className={commerce.stack}>
      <p>{t("togetherIntro", { count: maximumBulk })}</p>
      {people.length > 0 && (
        <details className={commerce.fold}>
          <summary>{t("chosen", { count: people.length })}</summary>
          <ul aria-label={t("chosenList")} className={commerce.list}>
            {people.map((person) => (
              <li key={person.id} className={commerce.row}>
                <span>{person.name}</span>
                <LeaveOut person={person} onPress={() => leaveOut(person.id)} />
              </li>
            ))}
          </ul>
          <Button variant="outline" onPress={chosenLearners.reset}>
            {t("leaveOutAll")}
          </Button>
        </details>
      )}
      {people.length > 0 || round > 0 ? (
        <Section title={t("changeAccess")}>
          <AccessChange id="together" people={people} onDone={() => setRound((count) => count + 1)} />
        </Section>
      ) : (
        <p>{t("chooseFirst")}</p>
      )}
    </div>
  );
}
