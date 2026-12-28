import {
  achievementsResponseSchema,
  certificateCheckSchema,
  certificateSchema,
  certificatesResponseSchema,
  issueCertificateRequestSchema,
  managedCertificateSchema,
  managedCertificatesQuerySchema,
  managedCertificatesResponseSchema,
  revokeCertificateRequestSchema,
  type Achievements,
  type Certificate,
  type ManagedCertificate,
} from "../../src/contracts/certificates";
import { exampleAchievements, exampleManagedCertificate } from "../../tests/support/operations-examples";
import { FiguresServer } from "./figures-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

/** Certificates of one student, and what a Super admin and anyone with the code see of them. */
export class CertificatesServer extends FiguresServer {
  certificates: ManagedCertificate[] = [structuredClone(exampleManagedCertificate)];
  /** Courses that are finished and have no certificate yet. */
  finishedCourses: { courseId: string; title: { en: string; "zh-HK": string } }[] = [];
  achievements: Achievements = structuredClone(exampleAchievements);

  constructor(identity: IdentityServer) {
    super(identity);
    const own = ({ id, code, holderName, courseTitle, tutorName, completedOn, issuedOn, state }: ManagedCertificate): Certificate => ({ id, code, holderName, courseTitle, tutorName, completedOn, issuedOn, state });
    this.on("GET /certificates", ({ context }) => {
      this.learner(context, false);
      return ok(certificatesResponseSchema, { items: this.certificates.map(own), nextCursor: null, available: this.finishedCourses });
    });
    this.on("POST /certificates", ({ context, request }) => {
      this.learner(context, false);
      const { courseId } = read(issueCertificateRequestSchema, this.body(request));
      const course = this.finishedCourses.find((one) => one.courseId === courseId);
      if (!course) throw new Refusal("ACTION_FORBIDDEN");
      this.finishedCourses = this.finishedCourses.filter((one) => one !== course);
      const made: ManagedCertificate = { ...structuredClone(exampleManagedCertificate), id: crypto.randomUUID(), code: "WXYZ-2345-6789", courseTitle: course.title };
      this.certificates.unshift(made);
      return ok(certificateSchema, own(made), 201);
    });
    this.on("GET /achievements", ({ context }) => {
      this.learner(context, false);
      return ok(achievementsResponseSchema, this.achievements);
    });
    this.on("GET /certificate-checks/*", ({ parts: [code] }) => {
      const found = this.certificates.find((one) => one.code === code);
      if (!found) throw new Refusal("NOT_FOUND");
      const { holderName, courseTitle, completedOn, issuedOn } = found;
      return ok(certificateCheckSchema, found.state === "revoked" ? { state: "revoked", revokedOn: "2027-01-05" } : { state: "valid", holderName, courseTitle, completedOn, issuedOn });
    });
    this.on("GET /managed-certificates", ({ context, query }) => {
      this.staff(context, "certificate.revoke");
      const { q, state } = read(managedCertificatesQuerySchema, query);
      const items = this.certificates.filter((one) => (!state || one.state === state) && (!q || `${one.holderName} ${one.code}`.toLowerCase().includes(q.toLowerCase())));
      return ok(managedCertificatesResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-certificates/*/revoke", ({ context, request, parts: [id] }) => {
      this.staff(context, "certificate.revoke");
      const { version, reason } = read(revokeCertificateRequestSchema, this.body(request));
      const found = this.certificates.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      this.proven(context);
      return ok(managedCertificateSchema, Object.assign(found, { version: version + 1, state: "revoked", revokedReason: reason, canRevoke: false }));
    });
  }
}
