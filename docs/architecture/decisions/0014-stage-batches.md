# 0014 Building a stage in batches

Status: Proposed, 26 December 2026, by Eshan Jain, who approved it for S03. Accepted when Sukhad Sahay approves the pull request that adds it.

## Context

Both developers are often busy with other work. Approving each small step held up S02. The briefs ask for short branches, and one pull request for each result.

## Decision

For S03, and for later stages that agree to it:

1. **One shared agreement first**, in its own small pull request, approved by both. A later change to it is also its own small pull request, and needs both.
2. **Each developer's Claude builds only that developer's side**, on one branch, without asking at each step. The paths are in `docs/ownership.md`.
3. **Until the sides are joined**, the pages run against a stand-in server that lives only in the tests, and the server is tested by direct requests. Both use the same schemas and examples.
4. **Branches are pushed at least at the end of each slice and each working day**, as a backup. They take in changes from `staging` by merging. Nobody rebases or force-pushes them.
5. **Halfway, each side joins both branches in a throwaway copy** and runs the tests. The copy is never pushed.
6. **At the end, the server merges first**, then the pages, joined to it and tested together. The other developer reviews everything.
7. **Each side opens one pull request**, when its whole side is built and tested locally. Both developers chose this for S03 on 26 December 2026. It has one commit for each slice, so it can be read slice by slice.
8. **It merges with a squash**, as record 0011 says.

**The riskiest part is still read first.** In S03 that is the tables, access rules and approval. Their commits come first in the server's pull request. In S04, payments, refunds and course access are each reviewed as soon as they are ready, not at the end.

A Claude still stops before spending money, touching a live service or a secret, changing the agreement, editing the other side, deleting data, merging, releasing or deploying.

## Consequences

| DSC-01 and DSC-02 say | Here | Cost |
| --- | --- | --- |
| Short branches, one for each issue | One long branch for each side | Mistakes are found later. Step 5 limits this. |
| One pull request for each result | Reviews wait until the end, one for each side | Two large reviews, close together. S02 was 8,000 to 9,000 changed lines for each side. |
| Approve a plan for each task | One approval for the stage | Less control over small choices, so the handoffs list them |

- S03 starts while the hosted checks of S02 are open. S02 stays open until they pass.
- GitHub's checks run only on pull requests and merges, so each side runs them on its own computer before opening one.
