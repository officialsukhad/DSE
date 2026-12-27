import {
  coursePerformanceSchema,
  courseStudentsQuerySchema,
  courseStudentsResponseSchema,
  performanceQuerySchema,
  performanceSchema,
  periodDetailSchema,
  periodsQuerySchema,
  periodsResponseSchema,
  type CoursePerformance,
  type CourseStudent,
  type Performance,
  type Period,
} from "../../src/contracts/performance";
import { exampleCoursePerformance, exampleCourseStudent, examplePerformance, examplePeriod } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { PlanningServer } from "./planning-server";
import { ok, read } from "./site-server";

/** What a student did, and what the tutor of a course sees of it. */
export class FiguresServer extends PlanningServer {
  performance: Performance = structuredClone(examplePerformance);
  /** Newest first. */
  weeks: Period[] = [structuredClone(examplePeriod), { ...structuredClone(examplePeriod), key: "2026-W52", from: "2026-12-21", to: "2026-12-27", isFinal: true, timedSeconds: 1800 }];
  months: Period[] = [{ ...structuredClone(examplePeriod), key: "2026-12", from: "2026-12-01", to: "2026-12-31", isFinal: true }];
  courseFigures: CoursePerformance = structuredClone(exampleCoursePerformance);
  courseStudents: CourseStudent[] = [structuredClone(exampleCourseStudent)];

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /performance", ({ context, query }) => {
      this.learner(context, false);
      const { days } = read(performanceQuerySchema, query);
      return ok(performanceSchema, { ...this.performance, days });
    });
    this.on("GET /performance/periods", ({ context, query }) => {
      this.learner(context, false);
      const { kind, limit } = read(periodsQuerySchema, query);
      return ok(periodsResponseSchema, { items: (kind === "week" ? this.weeks : this.months).slice(0, limit), nextCursor: null });
    });
    this.on("GET /performance/periods/*", ({ context, parts: [key] }) => {
      this.learner(context, false);
      const periods = key!.includes("W") ? this.weeks : this.months;
      const at = periods.findIndex((period) => period.key === key);
      if (at < 0) throw new Refusal("NOT_FOUND");
      return ok(periodDetailSchema, { period: periods[at]!, before: periods[at + 1] ?? null, topics: this.performance.topics });
    });
    this.on("GET /managed-courses/*/performance", ({ context }) => {
      this.staff(context, "course.edit");
      return ok(coursePerformanceSchema, this.courseFigures);
    });
    this.on("GET /managed-courses/*/students", ({ context, query }) => {
      this.staff(context, "course.edit");
      const { q } = read(courseStudentsQuerySchema, query);
      const items = this.courseStudents.filter(({ name }) => !q || name.toLowerCase().includes(q.toLowerCase()));
      return ok(courseStudentsResponseSchema, { items, nextCursor: null });
    });
  }
}
