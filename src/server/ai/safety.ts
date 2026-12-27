import "server-only";
import type { askTutorRequestSchema } from "../../contracts/assistant";
import type { z } from "zod";

/**
 * Finds a student who may be in danger, before anything is sent to a provider. A wrong find only shows where to get
 * help, so it looks for more rather than less. Schoolwork about these things, without the student in it, is left alone.
 */
const inEnglish =
  /\b(?:kill(?:ing)?|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?)\s+my\s?self\b|\b(?:end(?:ing)?|take|taking)\s+my\s+(?:own\s+)?life\b|\b(?:i|i'm|im|i\s+am)\b[^.!?\n]{0,30}\b(?:suicidal|want\s+to\s+die|wanna\s+die|better\s+off\s+dead|don'?t\s+want\s+to\s+(?:live|be\s+alive))\b|\b(?:abus(?:es|ing|ed)|molest(?:s|ing|ed)?|rap(?:es|ing|ed)|beats|hits)\s+me\b/iu;
const inChinese =
  /我[^。！？\n]{0,10}(?:想死|想自殺|想自杀|要自殺|要自杀|自殘|自残|不想活|唔想活|唔想生存|結束生命|结束生命|了結自己|伤害自己|傷害自己|𠝹手)|(?:非禮|非礼|性侵|強姦|强奸|虐待|虐打|毒打)(?:咗|了|過|过)?我|我(?:被|畀|俾)[^。！？\n]{0,8}(?:非禮|非礼|性侵|強姦|强奸|虐待|虐打|毒打)/u;

export const isAboutSafety = (typed: string): boolean => {
  const text = typed.normalize("NFKC").replaceAll("’", "'");
  return inEnglish.test(text) || inChinese.test(text);
};

type Language = z.infer<typeof askTutorRequestSchema>["language"];

const safety = {
  en: "It sounds like you may be going through something very hard. You don't have to face it alone, and a person can help you better than this page can.\n\nIf you are in danger now, call 999.\nTo talk to someone at any hour, call the Mental Health Support Hotline on 18111, or The Samaritans on 2896 0000. Both are open 24 hours.\nYou can also tell an adult you trust, such as a parent, a teacher or a school social worker.",
  "zh-HK":
    "你可能正面對很難受的事情。你不必獨自承受，而真人比這個頁面更能幫到你。\n\n如果你現在有危險，請致電999。\n想找人傾談，可隨時致電「情緒通」精神健康支援熱線18111，或撒瑪利亞會2896 0000，兩者都是24小時服務。\n你也可以告訴一位你信任的成年人，例如父母、老師或學校社工。",
};
const noSource = {
  en: "The lessons and notes that are open to you do not cover this, so I would rather not guess. You can ask our staff instead.",
  "zh-HK": "你可以使用的課堂和筆記沒有涵蓋這個問題，所以我不想猜測。你可以改為向我們的職員查詢。",
};
const inWriting = (language: Language) => (language === "en" ? "en" : "zh-HK");
export const safetyText = (language: Language): string => safety[inWriting(language)];
export const noSourceText = (language: Language): string => noSource[inWriting(language)];
