import {
  featuredCoursesSchema,
  libraryQuerySchema,
  libraryResponseSchema,
  managedTutorsResponseSchema,
  videoUsageSchema,
  type LibraryItem,
  type ManagedTutor,
  type VideoUsage,
} from "../../src/contracts/operations";
import { exampleLibraryItem, exampleVideoUsage } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { LearnersServer } from "./learners-server";
import { ok, read } from "./site-server";

/** Tutors, the courses on the home page, everything tutors made, and what the videos need. */
export class LibraryServer extends LearnersServer {
  tutors: ManagedTutor[] = [
    { id: "00000000-0000-4000-8000-000000009701", name: "First Tutor", courses: 2, students: 14, waitingWork: 0, profileId: null },
    { id: "00000000-0000-4000-8000-000000009702", name: "Second Tutor", courses: 0, students: 0, waitingWork: 0, profileId: null },
  ];
  featured = { version: 0, courseIds: [] as string[] };
  library: LibraryItem[] = [
    structuredClone(exampleLibraryItem),
    { ...structuredClone(exampleLibraryItem), id: "00000000-0000-4000-8000-000000009703", kind: "document", title: "Failed notes", state: "failed", isInPublishedCourse: false },
  ];
  videoUsage: VideoUsage = structuredClone(exampleVideoUsage);

  protected override featuredIds() {
    return this.featured.courseIds;
  }

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /managed-tutors", ({ context }) => {
      this.staff(context, "role.grant", "earning.approve");
      return ok(managedTutorsResponseSchema, { items: this.tutors, nextCursor: null });
    });
    this.on("GET /featured-courses", ({ context }) => {
      this.staff(context, "course.publish");
      return ok(featuredCoursesSchema, this.featured);
    });
    this.on("PUT /featured-courses", ({ context, request }) => {
      this.staff(context, "course.publish");
      const { version, courseIds } = read(featuredCoursesSchema, this.body(request));
      if (version !== this.featured.version) throw new Refusal("CONFLICT");
      this.featured = { version: version + 1, courseIds };
      return ok(featuredCoursesSchema, this.featured);
    });
    this.on("GET /content-library", ({ context, query }) => {
      this.staff(context, "course.approve", "note.publish");
      const { kind, unused, q, state } = read(libraryQuerySchema, query);
      return ok(libraryResponseSchema, { items: this.library.filter((one) => (!kind || one.kind === kind) && (!state || one.state === state) && (!unused || !one.isInPublishedCourse) && (!q || one.title.includes(q))), nextCursor: null });
    });
    this.on("GET /video-usage", ({ context, query }) => {
      this.staff(context, "integration.manage");
      return ok(videoUsageSchema, { ...this.videoUsage, month: query.get("month")! });
    });
  }
}
