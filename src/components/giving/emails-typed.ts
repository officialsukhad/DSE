import { emailSchema } from "../../contracts/identity";

/** Emails as people paste them: one on each line, or with commas. The same one twice counts once. */
export function emailsTyped(text: string) {
  const emails: string[] = [];
  const wrong: string[] = [];
  const seen = new Set<string>();
  for (const typed of text.split(/[\s,;，；、]+/).filter(Boolean)) {
    const key = typed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    (emailSchema.safeParse(typed).success ? emails : wrong).push(typed);
  }
  return { emails, wrong };
}
