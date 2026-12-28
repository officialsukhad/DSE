/**
 * The subjects that the site starts with, in its order. No public request lists a subject before a course has it, and a
 * student plans for all their subjects. A name in the catalogue goes before the one here.
 */
export const firstSubjects = [
  { key: "english-language", name: { en: "English Language", "zh-HK": "英國語文" } },
  { key: "chinese-language", name: { en: "Chinese Language", "zh-HK": "中國語文" } },
  { key: "mathematics", name: { en: "Mathematics", "zh-HK": "數學" } },
  { key: "mathematics-m1", name: { en: "Mathematics M1", "zh-HK": "數學 M1" } },
  { key: "mathematics-m2", name: { en: "Mathematics M2", "zh-HK": "數學 M2" } },
  { key: "biology", name: { en: "Biology", "zh-HK": "生物" } },
  { key: "physics", name: { en: "Physics", "zh-HK": "物理" } },
  { key: "chemistry", name: { en: "Chemistry", "zh-HK": "化學" } },
  { key: "economics", name: { en: "Economics", "zh-HK": "經濟" } },
  { key: "geography", name: { en: "Geography", "zh-HK": "地理" } },
  { key: "history", name: { en: "History", "zh-HK": "歷史" } },
  { key: "citizenship-and-social-development", name: { en: "Citizenship and Social Development", "zh-HK": "公民與社會發展" } },
] as const;
