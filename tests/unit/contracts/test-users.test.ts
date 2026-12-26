import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { permissions } from "../../../src/contracts/permissions";
import { signedInWorkspaces } from "../../../src/contracts/routes";
import { viewerSchema } from "../../../src/contracts/viewer";
import { testUsers } from "../../support/test-users";

const users = Object.values(testUsers);

describe("permissions", () => {
  it("are unique and named thing.action", () => {
    expect(new Set(permissions).size).toBe(permissions.length);
    for (const name of permissions) expect(name).toMatch(/^[a-z][A-Za-z]*\.[a-z]+$/);
  });

  it("are each held by a test user", () => {
    expect(permissions.filter((name) => !users.some((user) => user.permissions.includes(name)))).toEqual([]);
  });

  it.each([
    ["support", "refund.approve"],
    ["teachingAssistant", "grade.release"],
    ["tutor", "course.approve"],
    ["content", "role.grant"],
  ] as const)("%s does not hold %s", (user, permission) => {
    expect(testUsers[user].permissions).not.toContain(permission);
  });
});

describe("test users", () => {
  it.each(Object.entries(testUsers))("%s is a valid viewer with no real contact details", (_, user) => {
    const { email, ...viewer } = user;
    expect(viewerSchema.parse(viewer)).toEqual(viewer);
    expect(email).toMatch(/@example\.invalid$/);
  });

  it("are 13 different people covering every signed-in workspace", () => {
    expect(users).toHaveLength(13);
    expect(new Set(users.map((user) => user.id)).size).toBe(13);
    expect(new Set(users.flatMap((user) => user.workspaces))).toEqual(new Set(signedInWorkspaces));
  });

  it("gives learners and unfinished people no staff permission", () => {
    const { student, noWorkspace, unfinishedProfile, staffWithoutSecondStep } = testUsers;
    for (const user of [student, noWorkspace, unfinishedProfile, staffWithoutSecondStep]) {
      expect(user.permissions).toEqual([]);
    }
  });

  it("are never imported by the app", () => {
    const importers = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && /["'](?:(?:[^"']*\/)?tests\/|[^"']*test-users)/.test(readFileSync(join("src", file), "utf8")),
    );
    expect(importers).toEqual([]);
  });
});
