import { describe, expect, it } from "vitest";
import { approverOf, pullBehind, type MergedPull, type PullReview } from "../../scripts/release/approval";

const pull: MergedPull = { number: 9, merged_at: "2027-01-02T00:00:00Z", merge_commit_sha: "merged", base: { ref: "main" }, head: { sha: "last" }, user: { login: "one" } };
const review = (login: string, state: string, commit = "last"): PullReview => ({ state, commit_id: commit, user: { login } });

describe("the approval of a release", () => {
  it("belongs to the merged pull request that made this commit of main", () => {
    expect(pullBehind([{ ...pull, merged_at: null }, { ...pull, base: { ref: "staging" } }, { ...pull, merge_commit_sha: "other" }], "merged")).toBeUndefined();
    expect(pullBehind([{ ...pull, base: { ref: "staging" } }, pull], "merged")).toBe(pull);
  });

  it.each([
    ["the other person approved the last commit", [review("two", "APPROVED")], "two"],
    ["a comment after an approval changes nothing", [review("two", "APPROVED"), review("two", "COMMENTED")], "two"],
    ["nobody looked", [], undefined],
    ["only the author approved", [review("one", "APPROVED")], undefined],
    ["an earlier commit was approved", [review("two", "APPROVED", "first")], undefined],
    ["the approval was taken back", [review("two", "APPROVED"), review("two", "CHANGES_REQUESTED")], undefined],
    ["it was dismissed", [review("two", "DISMISSED")], undefined],
    ["a third person still asks for changes", [review("two", "APPROVED"), review("three", "CHANGES_REQUESTED")], undefined],
    ["it was approved after changes", [review("two", "CHANGES_REQUESTED", "first"), review("two", "APPROVED")], "two"],
  ])("%s", (_, reviews, expected) => {
    expect(approverOf(pull, reviews)).toBe(expected);
  });
});
