import { describe, expect, it } from "vitest";
import { managedProgrammeSchema } from "../../../src/contracts/jupas";
import { exampleProgramme } from "../../support/operations-examples";
import { programmeFormOf, programmeOf } from "../../../src/components/jupas/programme-form";

describe("a programme in the editor", () => {
  it("comes back unchanged when nothing is typed", () => {
    expect(programmeOf(programmeFormOf(exampleProgramme), exampleProgramme.revision)).toEqual(exampleProgramme);
  });
  it("can say that there is no rule we can count with", () => {
    const form = { ...programmeFormOf(exampleProgramme), hasRule: false };
    expect(managedProgrammeSchema.parse(programmeOf(form, 1)).scoreRule).toBeNull();
  });
  it("points at the field of a number that is none", () => {
    const form = programmeFormOf(exampleProgramme);
    form.steps[1]!.weight = "1,5";
    form.points["5"] = "x";
    const checked = managedProgrammeSchema.safeParse(programmeOf(form, 1));
    expect(checked.error?.issues.map(({ path }) => path.join(".")).sort()).toEqual(["scoreRule.points.5", "scoreRule.steps.1.weight"]);
  });
});
