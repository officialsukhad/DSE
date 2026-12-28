/**
 * Whether the other partner looked at what goes to production. GitHub's free plan cannot ask for that in a private repository,
 * so the release job does. It stops a mistake. It cannot stop someone who may push, because they can also change the job.
 */

export interface MergedPull {
  readonly number: number;
  readonly merged_at: string | null;
  readonly merge_commit_sha: string | null;
  readonly base: { readonly ref: string };
  readonly head: { readonly sha: string };
  readonly user: { readonly login: string } | null;
}

export interface PullReview {
  readonly state: string;
  readonly commit_id: string | null;
  readonly user: { readonly login: string } | null;
}

/** The merged pull request that made this commit of `main`. */
export const pullBehind = (pulls: readonly MergedPull[], sha: string): MergedPull | undefined =>
  pulls.find((pull) => pull.merged_at !== null && pull.base.ref === "main" && pull.merge_commit_sha === sha);

/** Who approved exactly what was merged, and did not write it. The last word of each person counts, and a comment is none. */
export function approverOf(pull: MergedPull, reviews: readonly PullReview[]): string | undefined {
  const last = new Map<string, PullReview>();
  for (const review of reviews) if (review.user && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) last.set(review.user.login, review);
  if (!pull.user || [...last.values()].some(({ state }) => state === "CHANGES_REQUESTED")) return undefined;
  for (const [login, { state, commit_id: commit }] of last) if (login !== pull.user.login && state === "APPROVED" && commit === pull.head.sha) return login;
  return undefined;
}
