import { importColumns } from "../../contracts/assessment";

/** A cell that no spreadsheet runs as a formula, and that keeps its commas, quotes and line breaks. */
const cell = (text: string) => {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const rows = (lines: readonly (readonly string[])[]) => lines.map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";

export const reportCsv = (head: readonly string[], lines: readonly (readonly string[])[]) => rows([head, ...lines]);

/** One made-up question of each kind. The first is there in both languages. */
export const exampleCsv = rows([
  [...importColumns],
  ["q1-en", "Square roots", "mathematics", "en", "q1", "choice", "Find \\(\\sqrt{9}\\).", '["9","3"]', '{"correct":[2],"marks":1}', "3 times 3 is 9.", "easy", "ownWork:", "draft"],
  ["q1-zh", "Square roots", "mathematics", "zh-HK", "q1", "choice", "求 \\(\\sqrt{9}\\)。", '["9","3"]', '{"correct":[2],"marks":1}', "3 乘 3 等於 9。", "easy", "ownWork:", "draft"],
  ["q2", "Lines", "mathematics", "en", "", "number", "Find the slope of \\(y = 2x + 1\\).", "", '{"value":"2","tolerance":"0","unit":""}', "It is the number before x.", "medium", "ownWork:", "draft"],
  ["q3", "Lines", "mathematics", "en", "", "written", "Explain what a slope is.", "", '{"guide":"How much y changes when x goes up by 1.","marks":2}', "", "medium", "ownWork:", "draft"],
]);

/** Gives a text to the browser as a file. The mark at the start tells a spreadsheet that it is UTF-8. */
export function saveText(name: string, text: string) {
  const address = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}
