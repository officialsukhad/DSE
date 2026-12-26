import { describe, expect, it } from "vitest";
import { permissions } from "../../../src/contracts/permissions";
import { signedInWorkspaces } from "../../../src/contracts/routes";
import { testUsers } from "../../support/test-users";
import { permissionsOf } from "../../../src/server/identity/permissions";

describe("the nine roles", () => {
  it.each(signedInWorkspaces)("%s may do exactly what the agreed table says", (workspace) => {
    // The table is written out separately in tests/support/test-users.ts.
    const allowed = permissionsOf([workspace]);
    for (const permission of permissions) {
      expect([permission, allowed.includes(permission)]).toEqual([
        permission,
        testUsers[workspace].permissions.includes(permission),
      ]);
    }
  });

  it("a visitor and a student may do nothing on it", () => {
    expect(permissionsOf([])).toEqual([]);
    expect(permissionsOf(["student"])).toEqual([]);
  });

  it("only a Super admin gives staff access", () => {
    expect(signedInWorkspaces.filter((workspace) => permissionsOf([workspace]).includes("role.grant"))).toEqual(["admin"]);
  });

  it("someone with two roles may do what either allows, once each", () => {
    const both = permissionsOf(["tutor", "content"]);
    expect(new Set(both)).toEqual(new Set([...permissionsOf(["tutor"]), ...permissionsOf(["content"])]));
    expect(new Set(both).size).toBe(both.length);
  });
});
