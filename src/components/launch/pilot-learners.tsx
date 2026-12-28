"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { pilotLearnerPath, pilotLearnersResponseSchema, type PilotLearner } from "../../contracts/launch";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { LearnerSearch } from "../learners/learner-search";
import { Action } from "../operations/action";

/** Before everyone can buy, only these students can. */
export function PilotLearners({ maximum, onChanged }: { maximum: number | null; onChanged: () => void }) {
  const t = useTranslations("launch");
  const all = useTranslations("form");
  const locale = useLocale();
  const pages = useOwnPages<PilotLearner>("/pilot-learners", pilotLearnersResponseSchema);
  const [learnerId, setLearnerId] = useState("");
  const [isMissing, setIsMissing] = useState(false);
  const [said, setSaid] = useState("");
  const request = useRequest();
  const changed = (words: string) => {
    setSaid(words);
    void pages.reload();
    onChanged();
  };
  const add = async () => {
    setIsMissing(!learnerId);
    if (!learnerId) return;
    const result = await request.send({ method: "PUT", path: pilotLearnerPath(learnerId) });
    if (!result?.ok) return;
    setLearnerId("");
    changed(t("learnerAdded"));
  };
  const isFull = request.failure?.code === "ACTION_FORBIDDEN";
  return (
    <Section title={t("learners")}>
      <p>{maximum === null ? t("learnersIntro") : t("learnersIntroOf", { maximum })}</p>
      <Said>{said}</Said>
      <LearnerSearch name="learnerId" label={t("learner")} searchLabel={t("findLearner")} searchHelp={t("findLearnerHelp")} value={learnerId} onChange={setLearnerId} />
      {isMissing && !learnerId && <p role="alert">{all("required")}</p>}
      {isFull ? <p role="alert">{t("learnersFull")}</p> : <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />}
      <div>
        <Button variant="outline" isBusy={request.isPending} isDisabled={request.waitSeconds > 0} onPress={() => void add()}>
          {t("addLearner")}
        </Button>
      </div>
      <ListOfPages pages={pages} label={t("learners")} empty={<p>{t("noLearners")}</p>}>
        {({ id, name, email, addedAt, hasBought }) => (
          <li key={id} className={commerce.item}>
            <span className={commerce.name}>{name ?? email}</span>
            <p className={commerce.note}>{[name && email, t("added", { time: shownMoment(locale, addedAt) }), t(hasBought ? "hasBought" : "hasNotBought")].filter(Boolean).join(" · ")}</p>
            <Action id={`pilot ${id}`} label={t("removeLearner")} named={name ?? email} intro={t("removeLearnerHelp")} call={() => ({ method: "DELETE", path: pilotLearnerPath(id) })} onDone={() => changed(t("learnerRemoved"))} onOutdated={() => void pages.reload()} />
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}
