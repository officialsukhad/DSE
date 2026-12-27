import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  comparisonSchema, jupasPlanSchema, jupasReleaseSchema, managedProgrammeSchema, managedProgrammesResponseSchema, programmeSchema, programmesResponseSchema, type JupasPlan, type JupasRelease,
  type ManagedProgramme,
  checkProgrammeResponseSchema,
} from "../../src/contracts/jupas";
import { exampleComparison, exampleJupasPlan, exampleProgramme } from "../support/operations-examples";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let content: Staff;
let student: Browser;
const query = "?locale=en";
const source = { ...exampleProgramme.source, checkedOn: "2026-12-01" };
const programme: ManagedProgramme = { ...exampleProgramme, source, revision: 0 };
const grades = exampleJupasPlan.scenarios[0]!.grades;

beforeAll(async () => {
  server = await startServer();
  [admin, content] = [await staffMember(server, "jupas-admin@example.invalid", "admin"), await staffMember(server, "jupas-content@example.invalid", "content")];
  student = await registerFully(server, "jupas-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const saveProgramme = (id: string, changes: Partial<ManagedProgramme> = {}, person = content) => {
  const body = { ...programme, ...changes };
  return person.browser.send("PUT /managed-jupas/[id]/programmes/[code]", body, { parts: { id, code: body.code } });
};
const act = async ({ browser }: Staff, { id }: JupasRelease, action: string) => {
  const { version } = await read(jupasReleaseSchema, browser, "GET /managed-jupas/[id]", undefined, { id });
  return browser.send("POST /managed-jupas/[id]/actions", { action, version, note: null }, { id });
};
async function publish(year: number, ...programmes: Partial<ManagedProgramme>[]): Promise<JupasRelease> {
  const release = await read(jupasReleaseSchema, content.browser, "POST /managed-jupas", { year });
  await read(jupasReleaseSchema, content.browser, "PUT /managed-jupas/[id]", { version: release.version, source }, { id: release.id });
  for (const changes of programmes) {
    const saved = await saveProgramme(release.id, changes);
    expect(saved.ok, await saved.clone().text()).toBe(true);
  }
  await act(content, release, "submit");
  return jupasReleaseSchema.parse(await (await act(admin, release, "publish")).json());
}
const search = (more = "", browser = student) => read(programmesResponseSchema, browser, "GET /jupas/programmes", undefined, { query: `${query}${more}` });

describe("JUPAS programmes", () => {
  it("are nothing until a release is published, and then of the newest year", async () => {
    expect(await search()).toEqual({ items: [], nextCursor: null, data: null, institutions: [] });
    const compare = { grades, codes: ["JS0001"] };
    expect(await refusal(student.send("POST /jupas/comparisons", compare, { query }))).toBe("NOT_FOUND");

    const release = await read(jupasReleaseSchema, content.browser, "POST /managed-jupas", { year: 2027 });
    expect(await refusal(act(content, release, "submit"))).toBe("VALIDATION_FAILED, source REQUIRED, items REQUIRED");
    expect(await refusal(admin.browser.send("POST /managed-jupas", { year: 2028 }))).toBe("FORBIDDEN");
    expect(await refusal(saveProgramme(release.id, {}, admin))).toBe("FORBIDDEN");
    const first = managedProgrammeSchema.parse(await (await saveProgramme(release.id)).json());
    expect(first).toEqual({ ...programme, revision: 1 });
    // The same save again, and then one that is behind.
    expect(managedProgrammeSchema.parse(await (await saveProgramme(release.id)).json())).toEqual(first);
    expect(await refusal(saveProgramme(release.id, { area: "law" }))).toBe("CONFLICT");
    const both = await Promise.all([saveProgramme(release.id, { revision: 1, area: "law" }), saveProgramme(release.id, { revision: 1, area: "arts" })]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await saveProgramme(release.id, { revision: 2, area: "science" })).status).toBe(200);
    const checked = await content.browser.send("POST /managed-jupas/[id]/check", { code: "JS0001", grades }, { query, parts: { id: release.id } });
    expect(checkProgrammeResponseSchema.parse(await checked.json()).score).toEqual(exampleComparison.items[0]!.score);
    await read(jupasReleaseSchema, content.browser, "PUT /managed-jupas/[id]", { version: 1, source }, { id: release.id });
    await act(content, release, "submit");
    expect(await refusal(saveProgramme(release.id, { revision: 3, area: "arts" }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(act(content, release, "publish"))).toBe("ACTION_FORBIDDEN");
    expect((await search()).data).toBeNull();
    expect((await act(admin, release, "publish")).status).toBe(200);

    expect(await search("&q=example")).toMatchObject({ items: [{ code: "JS0001", title: "Example Studies", isSaved: false }], data: { year: 2027, number: 1 }, institutions: ["Example University"] });
    expect(await read(comparisonSchema, student, "POST /jupas/comparisons", { grades, codes: ["JS0001", "JS9999"] }, { query })).toMatchObject({
      items: exampleComparison.items.map((item) => ({ ...item, source })), notFound: ["JS9999"],
    });
    expect(await refusal(student.send("POST /jupas/comparisons", { grades: [grades[0], grades[0]], codes: ["JS0001"] }, { query }))).toBe("VALIDATION_FAILED, grades.1.subject INVALID_FORMAT");
    expect(await read(programmeSchema, student, "GET /jupas/programmes/[code]", undefined, { query: "?locale=zh-HK", parts: { code: "JS0001" } })).toMatchObject({ title: "示例課程", data: { year: 2027 } });
    expect(await refusal(student.send("GET /jupas/programmes/[code]", undefined, { query, parts: { code: "JS9999" } }))).toBe("NOT_FOUND");
    expect(await refusal(content.browser.send("GET /jupas/programmes", undefined, { query }))).toBe("ACTION_FORBIDDEN");
  });

  it("come in pages, can be filtered, and a new release starts from the last", async () => {
    await publish(2029, { code: "JS2001" }, { code: "JS1002", area: "law" }, { code: "JS1001" });
    const first = await search("&limit=2");
    expect(first.items.map(({ code }) => code)).toEqual(["JS1001", "JS1002"]);
    expect((await search(`&limit=2&cursor=${first.nextCursor}`)).items.map(({ code }) => code)).toEqual(["JS2001"]);
    expect((await search("&area=law")).items.map(({ code }) => code)).toEqual(["JS1002"]);
    expect((await search("&institution=Nowhere")).items).toEqual([]);
    const next = await read(jupasReleaseSchema, content.browser, "POST /managed-jupas", { year: 2029 });
    expect(next).toMatchObject({ number: 2, programmes: 3, state: "draft", source });
    const page = await read(managedProgrammesResponseSchema, admin.browser, "GET /managed-jupas/[id]/programmes", undefined, { query: "?q=JS2", parts: { id: next.id } });
    expect(page.items).toMatchObject([{ code: "JS2001", revision: 1 }]);
    const remove = (revision: number, person = content, id = next.id) => person.browser.send("DELETE /managed-jupas/[id]/programmes/[code]", undefined, { query: `?revision=${revision}`, parts: { id, code: "JS2001" } });
    expect(await refusal(remove(2))).toBe("CONFLICT");
    expect(await refusal(remove(1, content, randomUUID()))).toBe("NOT_FOUND");
    expect(await refusal(remove(1, { ...content, browser: student }))).toBe("FORBIDDEN");
    expect((await Promise.all([remove(1), remove(1)])).map(({ status }) => status)).toEqual([204, 204]);
    expect(await read(jupasReleaseSchema, content.browser, "GET /managed-jupas/[id]", undefined, { id: next.id })).toMatchObject({ programmes: 2 });
    // What students see now keeps it, and cannot be changed.
    expect((await search("&q=JS2001")).items).toHaveLength(1);
    const [shown] = await server.sql<{ id: string }>("select id from app.data_releases where kind = 'jupas' and state = 'published' order by year desc limit 1");
    expect(await refusal(remove(1, content, shown!.id))).toBe("ACTION_FORBIDDEN");
  });
});

describe("a student's JUPAS plan", () => {
  const save = (browser: Browser, changes: Partial<JupasPlan>) => browser.send("PUT /jupas/plan", { version: 0, scenarios: [], choices: [], checklist: [], ...changes });
  it("is their own, keeps their order, and refuses an old version", async () => {
    const { scenarios, checklist } = exampleJupasPlan;
    expect(await read(jupasPlanSchema, student, "GET /jupas/plan")).toEqual({ version: 0, scenarios: [], choices: [], checklist: [] });
    expect(await refusal(save(student, { choices: ["JS1001", "JS9999"] }))).toBe("VALIDATION_FAILED, choices.1 INVALID_FORMAT");
    const mine = { scenarios, checklist, choices: ["JS2001", "JS1001"] };
    const saved = await Promise.all([save(student, mine), save(student, mine)]);
    expect(await Promise.all(saved.map(async (response) => jupasPlanSchema.parse(await response.json())))).toEqual([{ ...mine, version: 1 }, { ...mine, version: 1 }]);
    expect(await refusal(save(student, { choices: [] }))).toBe("CONFLICT");
    expect((await search("&saved=true")).items.map(({ code }) => code)).toEqual(["JS1001", "JS2001"]);
    const other = await registerFully(server, "jupas-other@example.invalid");
    expect((await search("&saved=true", other)).items).toEqual([]);
    expect(await read(jupasPlanSchema, other, "GET /jupas/plan")).toMatchObject({ version: 0 });
    // One that is no longer in the data stays until the student removes it.
    await publish(2031, { code: "JS1001" });
    expect((await save(student, { ...mine, version: 1, checklist: [] })).status).toBe(200);
    expect((await search("&saved=true")).items.map(({ code }) => code)).toEqual(["JS1001"]);
  });
});
