import { z } from "zod";
import { permissions } from "./permissions";
import { signedInWorkspaces } from "./routes";

/** What is left before a session opens anything, in the order it is asked. The server enforces the order. */
export const signInSteps = [
  "verifyEmail",
  "setUpSecondStep",
  "secondStep",
  "acceptTerms",
  "confirmDetails",
  "verifyPhone",
] as const;

export type SignInStep = (typeof signInSteps)[number];

/**
 * What the web app may know about the signed-in person. The server builds it from the session.
 * It decides what to show, never what is allowed: the server checks every request again.
 */
export const viewerSchema = z
  .strictObject({
    id: z.string().min(1),
    /** Null until every step is done, so that no saved name shows before the person has typed it. */
    displayName: z.string().min(1).nullable(),
    /** Both names are settled and the phone is verified. It can be true with a step left. */
    profileComplete: z.boolean(),
    nextStep: z.enum(signInSteps).nullable(),
    workspaces: z.array(z.enum(signedInWorkspaces)),
    permissions: z.array(z.enum(permissions)),
  })
  .refine(
    ({ nextStep, displayName, workspaces, permissions }) =>
      nextStep === null || (displayName === null && workspaces.length === 0 && permissions.length === 0),
    { error: "must open nothing while a step is left", path: ["nextStep"] },
  )
  .refine(({ nextStep, displayName, profileComplete }) => nextStep !== null || (profileComplete && displayName !== null), {
    error: "must name a step while the profile is incomplete",
    path: ["nextStep"],
  });

export type Viewer = z.infer<typeof viewerSchema>;

/** `GET /viewer`. Null when signed out. */
export const currentViewerResponseSchema = z.strictObject({ viewer: viewerSchema.nullable() });

/** The reply to every request that finishes a step. */
export const viewerResponseSchema = z.strictObject({ viewer: viewerSchema });
