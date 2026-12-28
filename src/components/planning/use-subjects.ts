import { useLocale } from "next-intl";
import { catalogueOptionsSchema } from "../../contracts/catalogue";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import { firstSubjects } from "./first-subjects";

type Choice = { id: string; label: string };
const withOthers = (list: readonly Choice[], others: readonly Choice[]) => [...list, ...others.filter(({ id }) => !list.some((one) => one.id === id))];

/** The names of the subjects. One that is no longer listed stays in the choices under its key. */
export function useSubjects() {
  const locale = useLocale();
  const { data, failure } = usePublicRead(withQuery("/catalogue/options", { locale }), catalogueOptionsSchema);
  const taught = data?.subjects.map(({ key, name }) => ({ id: key, label: name })) ?? [];
  const all = withOthers(taught, firstSubjects.map(({ key, name }) => ({ id: key, label: name[locale] })));
  const nameOf = (key: string) => all.find(({ id }) => id === key)?.label ?? key;
  const named = (keys: readonly string[]) => keys.map((id) => ({ id, label: nameOf(id) }));
  return {
    hasFailed: failure !== null,
    nameOf,
    /** Those that a published course has, and these. */
    with: (keys: readonly string[]) => withOthers(taught, named(keys)),
    /** Also those that no course has yet, and these. */
    every: (keys: readonly string[]) => withOthers(all, named(keys)),
  };
}
