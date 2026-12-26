import { z } from "zod";
import { permissions } from "./permissions";
import { signedInWorkspaces } from "./routes";

/**
 * What the web app may know about the signed-in person. The server builds it from the session.
 * It decides what to show, never what is allowed: the server checks every request again.
 */
export const viewerSchema = z.strictObject({
  id: z.string().min(1),
  /** Null until the person completes their profile. */
  displayName: z.string().min(1).nullable(),
  profileComplete: z.boolean(),
  workspaces: z.array(z.enum(signedInWorkspaces)),
  permissions: z.array(z.enum(permissions)),
});

export type Viewer = z.infer<typeof viewerSchema>;
