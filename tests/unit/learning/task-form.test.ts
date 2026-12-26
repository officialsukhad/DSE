import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { taskContentSchema } from "../../../src/contracts/marking";
import { en } from "../../../src/i18n/messages/en";
import { exampleTask } from "../../support/learning-examples";
import type { Translate } from "../../../src/components/identity/failure-wording";
import { checkTask, emptyTask, missingInTask, refusedTask, taskFormOf, type TaskForm } from "../../../src/components/learning/task-form";

const t = createTranslator({ locale: "en", messages: en }) as unknown as Translate;
const { content } = exampleTask;
const problemsOf = (change: Partial<TaskForm>) => {
  const checked = checkTask({ ...taskFormOf(content), ...change }, t);
  return "problems" in checked ? checked.problems.map(({ name, label, message }) => `${name} | ${label} | ${message}`) : [];
};

describe("the form of a task", () => {
  it("saves a task as it was read", () => {
    expect(checkTask(taskFormOf(content), t)).toEqual({ content });
  });
  it("makes a new task that the agreement takes, and says what is missing in it", () => {
    const made = emptyTask({ en: "Trip", "zh-HK": "旅行" }, "essay", "zh-HK");
    expect(taskContentSchema.parse(made)).toEqual(made);
    expect(taskFormOf(made).languages).toEqual(["zh-HK"]);
    expect(missingInTask(made)).toEqual(["prompt.zh-HK", "guide.zh-HK"]);
    expect(missingInTask(content)).toEqual([]);
  });
  it("leaves out a language that is not chosen", () => {
    const checked = checkTask({ ...taskFormOf(content), languages: ["en"] }, t);
    expect(checked).toMatchObject({ content: { prompt: { "zh-HK": null }, guide: { "zh-HK": null }, criteria: [{ description: { "zh-HK": null } }] } });
  });
  it("names the field that is wrong", () => {
    expect(problemsOf({ minutes: "2" })).toEqual([`minutes | ${en.tasks.field.minutes} | ${t("form.outOfRange", { min: 5, max: 300 })}`]);
    expect(problemsOf({ from: "400", to: "200" })).toEqual([`length.to | ${en.tasks.field.to} | ${en.tasks.lengthWrong}`]);
    expect(problemsOf({ from: "400", to: "" })).toEqual([`length.to | ${en.tasks.field.to} | ${en.tasks.lengthWrong}`]);
    expect(problemsOf({ criteria: [] })).toEqual([`criteria | ${en.tasks.field.criteria} | ${en.form.required}`]);
    const [first] = taskFormOf(content).criteria;
    expect(problemsOf({ criteria: [{ ...first!, name: { en: "", "zh-HK": "x" }, maximum: "0" }] })).toEqual([
      `criteria.0.name.en | Point 1, ${en.tasks.field.name}, ${en.publishing.language.en} | ${en.form.required}`,
      `criteria.0.maximum | Point 1, ${en.tasks.field.maximum} | ${t("form.outOfRange", { min: 1, max: 100 })}`,
    ]);
    expect(problemsOf({ languages: [] })).toHaveLength(1);
  });
  it("finds the field for what the server refuses", () => {
    expect(refusedTask([{ path: "content.prompt.en.0.text", code: "REQUIRED" }], t)).toMatchObject([{ name: "prompt.en" }]);
  });
});
