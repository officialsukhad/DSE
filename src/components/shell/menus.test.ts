import { expect, it } from "vitest";
import { destinationsIn, type Workspace } from "../../contracts/routes";
import { menus } from "./menus";

it.each(Object.keys(menus) as Workspace[])("the %s menu lists each of its destinations once", (workspace) => {
  const listed = menus[workspace].flatMap((section) => section.items);
  expect([...listed].sort()).toEqual(destinationsIn(workspace).sort());
});
