import "server-only";
import type { Cue } from "./company";

const time = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: " ", lrm: "", rlm: "" };

function secondsOf(text: string | undefined): number | null {
  const [, hours = "0", minutes, seconds, thousandths] = time.exec(text ?? "") ?? [];
  if (minutes === undefined) return null;
  return (Number(hours) * 3600_000 + Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(thousandths)) / 1000;
}

/** The words that people read. Marks for a voice or a style are left out, and it is only ever shown as text. */
const plain = (lines: readonly string[]) =>
  lines
    .join("\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name: string) => entities[name]!)
    .replace(/[^\P{Cc}\n]/gu, "")
    .trim();

/** Reads a WebVTT file. Null if it is not one, if a time goes backwards, or if nothing is said in it. */
export function readVtt(file: string): Cue[] | null {
  const text = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const [header = "", ...blocks] = text.split(/\n{2,}/);
  if (!/^WEBVTT(?:[ \t\n]|$)/.test(header) || header.includes("-->")) return null;
  const cues: Cue[] = [];
  let last = 0;
  for (const block of blocks) {
    const lines = block.split("\n").filter((line, i) => i > 0 || line !== "");
    if (lines.length === 0 || /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]!)) continue;
    // A cue may have a name in the line before its times.
    const at = lines[0]!.includes("-->") ? 0 : 1;
    const [from, to] = (lines[at] ?? "").split(/[ \t]+-->[ \t]+/).map((part) => secondsOf(part.trim().split(/[ \t]/)[0]));
    if (from === null || from === undefined || to === null || to === undefined || to <= from || from < last) return null;
    last = from;
    const words = plain(lines.slice(at + 1));
    if (words) cues.push({ from, to, text: words });
  }
  return cues.length > 0 ? cues : null;
}

function timeOf(seconds: number): string {
  const thousandths = Math.round(seconds * 1000);
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(Math.floor(thousandths / 3600_000))}:${pad(Math.floor(thousandths / 60_000) % 60)}:${pad(Math.floor(thousandths / 1000) % 60)}.${pad(thousandths % 1000, 3)}`;
}

/** The same captions as a file for the video company. */
export const toVtt = (cues: readonly Cue[]): string =>
  ["WEBVTT", ...cues.map(({ from, to, text }) => {
    const words = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n{2,}/g, "\n");
    return `${timeOf(from)} --> ${timeOf(to)}\n${words}`;
  })].join("\n\n") + "\n";
