import { useLocale } from "next-intl";
import { catalogueOptionsSchema, subjectsResponseSchema } from "../../contracts/catalogue";
import { usePublicRead, withQuery } from "../catalogue/public-read";

type Choice = { id: string; label: string };
const withOthers = (list: readonly Choice[], others: readonly Choice[]) => [...list, ...others.filter(({ id }) => !list.some((one) => one.id === id))];
const asChoices = (subjects: readonly { key: string; name: string }[] = []) => subjects.map(({ key, name }) => ({ id: key, label: name }));

/** The names of the subjects. One that is no longer listed stays in the choices under its key. */
export function useSubjects() {
  const locale = useLocale();
  const options = usePublicRead(withQuery("/catalogue/options", { locale }), catalogueOptionsSchema);
  const subjects = usePublicRead(withQuery("/subjects", { locale }), subjectsResponseSchema);
  const taught = asChoices(options.data?.subjects);
  const all = withOthers(asChoices(subjects.data?.items), taught);
  const nameOf = (key: string) => all.find(({ id }) => id === key)?.label ?? key;
  const named = (keys: readonly string[]) => keys.map((id) => ({ id, label: nameOf(id) }));
  return {
    hasFailed: options.failure !== null || subjects.failure !== null,
    nameOf,
    /** Those that a published course has, and these. */
    with: (keys: readonly string[]) => withOthers(taught, named(keys)),
    /** Also those that no course has yet, and these. */
    every: (keys: readonly string[]) => withOthers(all, named(keys)),
  };
}
