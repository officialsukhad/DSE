import { locales } from "../../i18n/locales";
import type { Translate } from "../identity/failure-wording";
import type { Both } from "../publishing/form-values";
import type { Problem } from "../publishing/problems";

/** Everything that students see in a list has a name in both languages. */
export const titleProblems = (t: Translate, title: Both): Problem[] =>
  locales.flatMap((language) => {
    const typed = title[language].trim();
    if (typed && typed.length <= 200) return [];
    const label = t("publishing.inLanguage", { field: t("courseEditor.field.title"), language: t(`publishing.language.${language}`) });
    return [{ name: `title.${language}`, label, message: typed ? t("form.tooLong", { max: 200 }) : t("form.required") }];
  });
