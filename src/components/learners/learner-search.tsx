"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { learnersResponseSchema, type LearnerSummary } from "../../contracts/operations";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";

const shortestSearch = 3;

type Accounts = { name: string; label: string; value: string; onChange: (id: string) => void };
type LearnerSearchProps = Accounts & {
  searchLabel: string;
  searchHelp: string;
  /** Offered before anything is searched for. */
  likely?: readonly LearnerSummary[];
  /** Cannot be chosen. */
  without?: string;
};

/** Finds one account of a student by name or email. A new search forgets the choice, so that nobody sends one they no longer see. */
export function LearnerSearch({ searchLabel, searchHelp, likely = [], without, ...accounts }: LearnerSearchProps) {
  const [search, setSearch] = useState("");
  const typed = useTypedSearch("", (text) => {
    setSearch(text.length < shortestSearch ? "" : text);
    accounts.onChange("");
  });
  return (
    <div className={commerce.stack}>
      <TextField type="search" label={searchLabel} help={searchHelp} autoComplete="off" maxLength={100} {...typed.fieldProps} />
      {search ? <Found key={search} search={search} without={without} {...accounts} /> : <Choice learners={likely} {...accounts} />}
    </div>
  );
}

function Found({ search, without, ...accounts }: { search: string; without: string | undefined } & Accounts) {
  const t = useTranslations("access");
  const { data, failure } = useOwn(withQuery("/learners", { q: search, limit: "10" }), learnersResponseSchema);
  if (!data) return <p role="status">{t(failure ? "searchFailed" : "searching")}</p>;
  const learners = data.items.filter(({ id }) => id !== without);
  return learners.length > 0 ? <Choice learners={learners} {...accounts} /> : <p role="status">{t("noAccount")}</p>;
}

function Choice({ learners, name, label, value, onChange }: { learners: readonly LearnerSummary[] } & Accounts) {
  const t = useTranslations("access");
  if (learners.length === 0) return null;
  return <Select name={name} label={label} placeholder={t("chooseAccount")} options={learners.map(({ id, name: own, email }) => ({ id, label: `${own ?? t("noName")}, ${email}` }))} value={value || null} onChange={(id) => onChange(String(id))} />;
}
