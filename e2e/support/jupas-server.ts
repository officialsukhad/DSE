import {
  checkProgrammeRequestSchema,
  checkProgrammeResponseSchema,
  comparisonRequestSchema,
  comparisonSchema,
  jupasPlanSchema,
  jupasReleaseSchema,
  jupasReleasesResponseSchema,
  managedProgrammeSchema,
  managedProgrammesResponseSchema,
  programmeSchema,
  programmesQuerySchema,
  programmesResponseSchema,
  saveJupasPlanRequestSchema,
  saveJupasReleaseRequestSchema,
  type JupasPlan,
  type JupasRelease,
  type ManagedProgramme,
} from "../../src/contracts/jupas";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import { createReleaseRequestSchema, releaseActionRequestSchema } from "../../src/contracts/planner";
import { exampleComparison, exampleJupasRelease, exampleProgramme } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { PreferencesServer } from "./preferences-server";
import { ok, read } from "./site-server";

/** Invented programmes of an invented university. The score is the worked example that both sides test with. */
export class JupasServer extends PreferencesServer {
  programmes: ManagedProgramme[] = [
    structuredClone(exampleProgramme),
    { ...structuredClone(exampleProgramme), code: "JS0002", title: { en: "Example Design", "zh-HK": "示例設計" }, area: "design", scoreRule: null, earlierScores: [] },
  ];
  isJupasPublished = true;
  jupasPlan: JupasPlan = { version: 0, scenarios: [], choices: [], checklist: [] };
  jupasReleases: JupasRelease[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addJupasForStudents();
    this.addJupasForStaff();
  }

  private readonly jupasData = exampleComparison.data;

  private addJupasForStudents() {
    this.on("GET /jupas/programmes", ({ context, query }) => {
      this.learner(context, false);
      const { locale, q, area, institution } = read(programmesQuerySchema, query);
      if (!this.isJupasPublished) return ok(programmesResponseSchema, { items: [], nextCursor: null, data: null, institutions: [] });
      const items = this.programmes
        .filter((one) => (!q || `${one.code} ${one.title[locale]}`.toLowerCase().includes(q.toLowerCase())) && (!area || one.area === area) && (!institution || one.institution[locale] === institution))
        .map((one) => ({ code: one.code, title: one.title[locale], institution: one.institution[locale], area: one.area, isSaved: this.jupasPlan.choices.includes(one.code) }));
      return ok(programmesResponseSchema, { items, nextCursor: null, data: this.jupasData, institutions: [...new Set(this.programmes.map((one) => one.institution[locale]))] });
    });
    this.on("GET /jupas/programmes/*", ({ context, query, parts: [code] }) => {
      this.learner(context, false);
      const { locale } = read(localeQuerySchema, query);
      const found = this.programmes.find((one) => one.code === code);
      if (!found || !this.isJupasPublished) throw new Refusal("NOT_FOUND");
      const { title, institution, area, requirements, scoreRule, earlierScores, source } = found;
      const isSaved = this.jupasPlan.choices.includes(found.code);
      return ok(programmeSchema, { code: found.code, title: title[locale], institution: institution[locale], area, requirements, scoreRule, earlierScores, source, isSaved, data: this.jupasData });
    });
    this.on("GET /jupas/plan", ({ context }) => {
      this.learner(context, false);
      return ok(jupasPlanSchema, this.jupasPlan);
    });
    this.on("PUT /jupas/plan", ({ context, request }) => {
      this.learner(context, false);
      const plan = read(saveJupasPlanRequestSchema, this.body(request));
      if (plan.version !== this.jupasPlan.version) throw new Refusal("CONFLICT");
      this.jupasPlan = { ...plan, version: plan.version + 1 };
      return ok(jupasPlanSchema, this.jupasPlan);
    });
    this.on("POST /jupas/comparisons", ({ context, request, query }) => {
      this.learner(context, false);
      const { locale } = read(localeQuerySchema, query);
      const { codes } = read(comparisonRequestSchema, this.body(request));
      return ok(comparisonSchema, this.jupasComparison(codes, locale));
    });
  }

  private jupasComparison(codes: string[], locale: "en" | "zh-HK") {
    const example = exampleComparison.items[0]!;
    const known = this.programmes.filter(({ code }) => codes.includes(code));
    return {
      data: this.jupasData,
      items: known.map(({ code, title, institution, scoreRule, earlierScores }) => ({ ...example, code, title: title[locale], institution: institution[locale], score: scoreRule ? example.score : null, earlierScores })),
      notFound: codes.filter((code) => !known.some((one) => one.code === code)),
    };
  }

  private addJupasForStaff() {
    const release = (id: string | undefined) => {
      const found = this.jupasReleases.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /managed-jupas", ({ context }) => {
      this.staff(context, "referenceData.edit", "referenceData.publish");
      return ok(jupasReleasesResponseSchema, { items: this.jupasReleases, nextCursor: null });
    });
    this.on("POST /managed-jupas", ({ context, request }) => {
      this.staff(context, "referenceData.edit");
      const { year } = read(createReleaseRequestSchema, this.body(request));
      const created: JupasRelease = { ...structuredClone(exampleJupasRelease), id: this.newId(), year, state: "draft", canEdit: true, actions: ["submit"], source: null };
      this.jupasReleases.unshift(created);
      return ok(jupasReleaseSchema, created, 201);
    });
    this.on("GET /managed-jupas/*", ({ context, parts: [id] }) => {
      this.staff(context, "referenceData.edit", "referenceData.publish");
      return ok(jupasReleaseSchema, release(id));
    });
    this.on("PUT /managed-jupas/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "referenceData.edit");
      const { version, source } = read(saveJupasReleaseRequestSchema, this.body(request));
      const found = release(id);
      if (found.version !== version) throw new Refusal("CONFLICT");
      return ok(jupasReleaseSchema, Object.assign(found, { version: version + 1, source }));
    });
    this.on("POST /managed-jupas/*/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "referenceData.edit", "referenceData.publish");
      const { action, version, note } = read(releaseActionRequestSchema, this.body(request));
      const found = release(id);
      if (found.version !== version) throw new Refusal("CONFLICT");
      if (!found.actions.includes(action)) throw new Refusal("ACTION_FORBIDDEN");
      const state = ({ submit: "inReview", return: "draft", publish: "published", withdraw: "withdrawn" } as const)[action];
      return ok(jupasReleaseSchema, Object.assign(found, { version: version + 1, note, state, canEdit: state === "draft", actions: [] }));
    });
    this.on("GET /managed-jupas/*/programmes", ({ context, query, parts: [id] }) => {
      this.staff(context, "referenceData.edit", "referenceData.publish");
      release(id);
      const q = new URLSearchParams(query).get("q")?.toLowerCase();
      return ok(managedProgrammesResponseSchema, { items: this.programmes.filter((one) => !q || `${one.code} ${one.title.en}`.toLowerCase().includes(q)), nextCursor: null });
    });
    this.on("PUT /managed-jupas/*/programmes/*", ({ context, request, parts: [id, code] }) => {
      this.staff(context, "referenceData.edit");
      release(id);
      const programme = read(managedProgrammeSchema, this.body(request));
      const index = this.programmes.findIndex((one) => one.code === code);
      if ((this.programmes[index]?.revision ?? 0) !== programme.revision) throw new Refusal("CONFLICT");
      const saved = { ...programme, revision: programme.revision + 1 };
      if (index < 0) this.programmes.push(saved);
      else this.programmes[index] = saved;
      return ok(managedProgrammeSchema, saved);
    });
    this.on("DELETE /managed-jupas/*/programmes/*", ({ context, query, parts: [id, code] }) => {
      this.staff(context, "referenceData.edit");
      if (!release(id).canEdit) throw new Refusal("ACTION_FORBIDDEN");
      const found = this.programmes.find((one) => one.code === code);
      if (!found) throw new Refusal("NOT_FOUND");
      if (String(found.revision) !== query.get("revision")) throw new Refusal("CONFLICT");
      this.programmes = this.programmes.filter((one) => one !== found);
      return { status: 204 };
    });
    this.on("POST /managed-jupas/*/check", ({ context, request, query, parts: [id] }) => {
      this.staff(context, "referenceData.edit", "referenceData.publish");
      release(id);
      const { code } = read(checkProgrammeRequestSchema, this.body(request));
      const [item] = this.jupasComparison([code], read(localeQuerySchema, query).locale).items;
      if (!item) throw new Refusal("NOT_FOUND");
      return ok(checkProgrammeResponseSchema, item);
    });
  }
}
