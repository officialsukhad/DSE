"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { jupasReleaseSchema, managedProgrammesResponseSchema, saveJupasReleaseRequestSchema, type JupasRelease, type ManagedProgramme } from "../../contracts/jupas";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { OfficialSource } from "../planning/official-source";
import type { ReferenceWorkspace } from "../planning/reference-data-page";
import { ReleaseActions, ReleaseState, SourceFields, sourceFormOf, sourceOf } from "../planning/release-parts";
import { focusField } from "../publishing/problem-list";
import { NeedsPermission } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { ProgrammeEditor, ProgrammeShown } from "./programme-editor";

export function JupasReleasePage({ releaseId, workspace }: { releaseId: string; workspace: ReferenceWorkspace }) {
  return (
    <NeedsPermission anyOf={["referenceData.edit", "referenceData.publish"]}>
      <Release releaseId={releaseId} workspace={workspace} />
    </NeedsPermission>
  );
}

function Release({ releaseId, workspace }: { releaseId: string; workspace: ReferenceWorkspace }) {
  const t = useTranslations("jupasData");
  const r = useTranslations("releases");
  const locale = useLocale();
  const path: `/${string}` = `/managed-jupas/${encodeURIComponent(releaseId)}`;
  const { data: release, failure, reload, set } = useOwn(path, jupasReleaseSchema);
  const [said, setSaid] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  return (
    <PageFrame
      title={release ? t("of", { year: String(release.year), number: release.number }) : t("title")}
      back={{ href: destinationPath(locale, workspace, "referenceData"), label: r("title") }}
      isLoading={!release && !failure}
      failure={release ? null : failure}
      onRetry={() => void reload()}
      isWide
    >
      {release && (
        <>
          <ReleaseState release={release} />
          <Said>{said}</Said>
          {release.canEdit ? (
            <SourceForm
              release={release}
              path={path}
              onChange={setIsChanged}
              onSaved={(next) => {
                set(next);
                setSaid(r("saved"));
              }}
              onOutdated={() => void reload()}
            />
          ) : (
            <Section title={r("source")}>{release.source ? <OfficialSource source={release.source} /> : <p>{r("noSource")}</p>}</Section>
          )}
          <Section title={t("programmes")}>
            <Programmes
              path={path}
              canEdit={release.canEdit}
              onSaved={(words) => {
                setSaid(words);
                void reload();
              }}
            />
          </Section>
          <Section title={r("next")}>
            <ReleaseActions
              release={release}
              path={path}
              reply={jupasReleaseSchema}
              isChanged={release.canEdit && isChanged}
              onOutdated={() => void reload()}
              onDone={(next, words) => {
                set(next);
                setSaid(words);
              }}
            />
          </Section>
        </>
      )}
    </PageFrame>
  );
}

type SourceFormProps = { release: JupasRelease; path: `/${string}`; onChange: (isChanged: boolean) => void; onSaved: (release: JupasRelease) => void; onOutdated: () => void };

function SourceForm({ release, path, onChange, onSaved, onOutdated }: SourceFormProps) {
  const t = useTranslations("releases");
  const all = useTranslations();
  const work = useDraft(`jupas release ${release.id}`, release.version, sourceFormOf(release.source));
  const { form, isChanged } = work;
  const [wasChanged, setWasChanged] = useState(false);
  if (wasChanged !== isChanged) {
    setWasChanged(isChanged);
    onChange(isChanged);
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const save = async () => {
    const body = { version: release.version, source: sourceOf(form) };
    const checked = saveJupasReleaseRequestSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    setErrors(wrong);
    if (!checked.success) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({ method: "PUT", path, body, reply: jupasReleaseSchema });
    if (!result) return;
    if (result.ok) {
      work.saved(form, result.data.version);
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <Section title={t("source")}>
      <KeptForm work={work} request={{ ...request, isGone: false, save: async () => save() }} errors={errors} label={t("save")} onSave={() => void save()} other={<p>{release.source?.name ?? t("noSource")}</p>}>
        <p className={commerce.note}>{t("sourceHelp")}</p>
        <SourceFields value={form} onChange={work.change} />
      </KeptForm>
    </Section>
  );
}

const newOne = "new";

/** The open programme stands in the address, so a reload and a change of language keep it. */
function Programmes({ path, canEdit, onSaved }: { path: `/${string}`; canEdit: boolean; onSaved: (words: string) => void }) {
  const t = useTranslations("jupasData");
  const params = useSearchParams();
  const open = params.get("programme");
  const [search, setSearch] = useState("");
  const [round, setRound] = useState(0);
  const typed = useTypedSearch("", (text) => setSearch(text.length < 2 ? "" : text));
  const choose = (code: string | null) => history.replaceState(null, "", code ? `${location.pathname}?programme=${encodeURIComponent(code)}` : location.pathname);
  const list = withQuery(`${path}/programmes`, { q: search || undefined });
  const saved = ({ code }: ManagedProgramme) => {
    choose(null);
    setRound((count) => count + 1);
    onSaved(t("programmeSaved", { code }));
  };
  const removed = (code: string) => {
    choose(null);
    setRound((count) => count + 1);
    onSaved(t("programmeRemoved", { code }));
  };
  if (open === newOne && canEdit) return <ProgrammeEditor path={path} programme={null} onSaved={saved} onRemoved={removed} onClose={() => choose(null)} onOutdated={() => setRound((count) => count + 1)} />;
  return (
    <>
      <div role="search" aria-label={t("search")} className={commerce.filters}>
        <TextField type="search" label={t("search")} help={t("searchHelp")} autoComplete="off" maxLength={100} {...typed.fieldProps} />
        {canEdit && (
          <Button variant="outline" onPress={() => choose(newOne)}>
            {t("add")}
          </Button>
        )}
      </div>
      <OwnList key={`${list} ${round}`} path={list} reply={managedProgrammesResponseSchema} label={t("programmes")} empty={search ? t("noneFound") : t("none")}>
        {(programme) => (
          <li key={programme.code} className={commerce.item}>
            <p className={commerce.row}>
              <strong>
                {programme.code} <span lang="en">{programme.title.en}</span> · <span lang="zh-HK">{programme.title["zh-HK"]}</span>
              </strong>
              {!programme.scoreRule && <StateBadge look="wait">{t("noRule")}</StateBadge>}
            </p>
            {open === programme.code ? (
              canEdit ? (
                <ProgrammeEditor path={path} programme={programme} onSaved={saved} onRemoved={removed} onClose={() => choose(null)} onOutdated={() => setRound((count) => count + 1)} />
              ) : (
                <ProgrammeShown path={path} programme={programme} onClose={() => choose(null)} />
              )
            ) : (
              <div>
                <Button variant="outline" aria-label={`${t(canEdit ? "change" : "look")}: ${programme.code}`} onPress={() => choose(programme.code)}>
                  {t(canEdit ? "change" : "look")}
                </Button>
              </div>
            )}
          </li>
        )}
      </OwnList>
    </>
  );
}
