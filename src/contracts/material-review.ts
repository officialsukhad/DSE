import { z } from "zod";
import { bankQuestionSchema, managedTestSchema } from "./assessment";
import { managedTaskSchema } from "./marking";
import { managedDocumentSchema, managedVideoSchema, numberSchema } from "./materials";

/**
 * `GET /managed-courses/{id}/materials/{materialId}?number=`, for the owner and for whoever is approving the course.
 * It shows exactly the version that a lesson names, with its answers, so that nothing is approved unseen.
 */
export const materialReviewSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("video"), video: managedVideoSchema }),
  z.strictObject({ kind: z.literal("document"), number: numberSchema, document: managedDocumentSchema, fileId: z.uuid() }),
  z.strictObject({
    kind: z.literal("test"),
    number: numberSchema,
    test: managedTestSchema,
    /** In the order of the test, each with the content of the version that the test names. */
    questions: z.array(z.strictObject({ id: z.uuid(), number: numberSchema, content: bankQuestionSchema.shape.content })),
  }),
  z.strictObject({ kind: z.literal("task"), number: numberSchema, task: managedTaskSchema }),
]);
export type MaterialReview = z.infer<typeof materialReviewSchema>;
/** A video has no number, so it is left out for one. */
export const materialReviewQuerySchema = z.object({ number: z.coerce.number().int().positive().optional() });
