import { describe, expect, it } from "vitest";
import type { Material } from "../../contracts/materials";
import type { ModuleForm } from "../publishing/form-values";
import { materialFor, withMaterial } from "./lesson-materials";

const notes: Material = { kind: "document", id: "notes", number: 1, canDownload: false };
const title = { en: "", "zh-HK": "" };
const lesson = (id: string, materials?: Material[]) => ({ id, title, minutes: "", ...(materials && { materials }) });
const modules: ModuleForm[] = [
  { id: "a", title, lessons: [lesson("1", [notes]), lesson("2")] },
  { id: "b", title, lessons: [lesson("3", [{ kind: "video", id: "film" }, notes])] },
];

describe("the materials of a course", () => {
  it("have one version in all lessons", () => {
    const changed = withMaterial(modules, { ...notes, number: 2, canDownload: true });
    const all = changed.flatMap(({ lessons }) => lessons.flatMap(({ materials }) => materials ?? []));
    expect(all.filter(({ id }) => id === "notes")).toEqual(Array(2).fill({ ...notes, number: 2, canDownload: true }));
    expect(changed[0]!.lessons[1]).toBe(modules[0]!.lessons[1]);
  });

  it("start with what other lessons have, and otherwise with the newest version", () => {
    const item = { kind: "document" as const, title, latest: 4, isReady: true };
    expect(materialFor(modules, { ...item, id: "notes" })).toEqual(notes);
    expect(materialFor(modules, { ...item, id: "other" })).toEqual({ kind: "document", id: "other", number: 4, canDownload: false });
    expect(materialFor(modules, { ...item, id: "other", latest: null })).toBeNull();
    expect(materialFor([], { ...item, kind: "video", id: "film", latest: null })).toEqual({ kind: "video", id: "film" });
  });
});
