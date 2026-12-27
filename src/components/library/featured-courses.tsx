"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { featuredCoursesSchema } from "../../contracts/operations";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import { Said, Section } from "../commerce/parts";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { moved, OrderedList } from "../publishing/ordered-list";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";

const most = 12;

/** U02, U03. The courses that stand first on the home page, in this order. */
export function FeaturedCourses() {
  const t = useTranslations("library");
  const { data, failure, reload, set } = useOwn("/featured-courses", featuredCoursesSchema);
  const [said, setSaid] = useState("");
  return (
    <Section title={t("featured")}>
      <p>{t("featuredHelp", { count: most })}</p>
      <Said>{said}</Said>
      {!data && failure && <FormProblem failure={failure} waitSeconds={0} />}
      {data && (
        <Order
          saved={data}
          onSaved={(saved) => {
            set(saved);
            setSaid(t("featuredSaved"));
          }}
          onOutdated={() => {
            setSaid(t("featuredChanged"));
            void reload();
          }}
        />
      )}
    </Section>
  );
}

type Featured = (typeof featuredCoursesSchema)["_output"];

function Order({ saved, onSaved, onOutdated }: { saved: Featured; onSaved: (saved: Featured) => void; onOutdated: () => void }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const { items: courses } = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const { form, change, drop } = useDraft("featured courses", saved.version, { courseIds: saved.courseIds });
  const request = useRequest();
  const nameOf = (id: string) => courses?.find((course) => course.id === id)?.title ?? t(courses ? "notPublic" : "loading");
  const rest = courses?.filter(({ id }) => !form.courseIds.includes(id)) ?? [];
  const save = async () => {
    const body = { version: saved.version, courseIds: form.courseIds };
    const result = await request.send({ method: "PUT", path: "/featured-courses", body, reply: featuredCoursesSchema });
    if (result?.ok) {
      drop();
      return onSaved(result.data);
    }
    if (result?.failure.code === "CONFLICT") {
      request.setFailure(null);
      onOutdated();
    }
  };
  return (
    <SaveForm request={request} errors={{}} saveLabel={t("saveFeatured")} onSave={() => void save()}>
      {form.courseIds.length === 0 ? (
        <p>{t("noFeatured")}</p>
      ) : (
        <OrderedList
          label={t("featured")}
          items={form.courseIds.map((id) => ({ key: id, name: nameOf(id), content: <span>{nameOf(id)}</span> }))}
          onMove={(from, to) => change({ courseIds: moved(form.courseIds, from, to) })}
          onRemove={(index) => change({ courseIds: form.courseIds.filter((_, at) => at !== index) })}
        />
      )}
      {form.courseIds.length < most && rest.length > 0 && (
        <Select key={form.courseIds.length} label={t("addCourse")} placeholder={t("chooseCourse")} options={rest.map(({ id, title }) => ({ id, label: title }))} value={null} onChange={(id) => id && change({ courseIds: [...form.courseIds, String(id)] })} />
      )}
    </SaveForm>
  );
}
