# Releasing

For whoever starts a release. **No hosting is set up yet, so there is no release job and nothing can be released.** The site will go to AWS Amplify once Sukhad says so ([0012](../architecture/decisions/0012-hosting.md)). What the job will need besides the hosting's own part is built and was tried on a computer with a stand-in: `scripts/release.ts`.

## What the job has to do, in this order

Only a person starts it, from `staging` for staging and from `main` for production. One release at a time for each place.

| Step | Command | Needs |
| --- | --- | --- |
| Production only: look for the other partner's approval | `node scripts/release.ts approved` | `RELEASE_SHA`, `GITHUB_REPOSITORY`, `GH_TOKEN` |
| Change the database. If this fails, stop. | `node scripts/release.ts migrate` | `RELEASE_DATABASE_URL` (the role `dse_migrator`) |
| Build and send the new version | The hosting's own | The hosting's key, and `FILES_ENDPOINT` for the build |
| Write the release down | `node scripts/release.ts write` | `RELEASE_DATABASE_URL`, `RELEASE_SHA`, `DEPLOYMENT_ID` (the hosting's name for this version), `APPROVED_BY`, and the switches that are on |
| Watch it for 15 minutes, and go back once | `node scripts/release.ts watch` | `RELEASE_DATABASE_URL`, `DEPLOYMENT_ID`, `APP_ORIGIN`, `GO_BACK_COMMAND` (the hosting's command, which gets the version as its last word) |

**If the hosting starts a release at every merge, turn that off.** Otherwise the new version is live before the database has changed, and nobody watches it.

Keys belong in GitHub's secrets, once for staging and once for production, each typed by its owner and never in chat. The job must run on GitHub's own computers and not on ours, because it holds the keys. They cost nothing while the repository is public. If it becomes private again, check that some free minutes are left.

## What GitHub's free plan cannot do

The repository is private and on the free plan since 28 December 2026. GitHub then has no protected branches and no environments. So nobody is stopped by GitHub, only by this agreement and later by our own job:

- **Production needs the other partner's approval.** The command `approved` looks for it: this commit of `main` must come from a merged pull request, whose last commit someone other than its author approved on GitHub. Without that, the job must stop before it builds or sends anything.
- **It stops a mistake, not a person.** Whoever may push can change the job, push straight to `main`, or write a workflow that reads the keys. That is so for both partners. Give nobody else the right to push, and keep both accounts behind a second step.
- **Look at `.github/` in every review.** Any change there can reach the keys.
- **If more people ever get access,** go back to a plan with protected branches and environments first, and make new keys.

## Each time, in this order

1. **Agree.** The client and the other partner approve this exact commit. Contacts, prices, refund terms, texts, support hours and who leads in an emergency are clear. Nothing else is merged until step 8.
2. **Know the way back.** On the page Releases, note which version is live. Make a point to return to in Neon, and check that the private files and the video sources have their own copy. Look at the page Site health: no alert is open. Look at Failed emails: nothing waits that nobody knows of.
3. **Pick a quiet time**, never during a test that students sit, and with two people who can stay for an hour.
4. **Start the release job.** For production, the other partner approved the pull request from `staging` into `main` before it was merged with a merge commit. The job checks that and stops if not.
   The job changes the database first. If that fails, nothing changed and the old version goes on. Then it sends the new version, writes it down, and watches it.
5. **Only the right people can buy.** The page Launch says the stage. While it is `building` or `pilot`, nobody else can, so nothing has to be hidden by hand.
6. **Try it yourself**, with accounts made for this: sign in, open the catalogue, open a lesson, play a video, save an answer, open a report, write a ticket. No real payment, unless the client and the payment company agreed first. Then match it with their records.
7. **Look three times**, and save each look on the page Releases: after 15 minutes, after an hour and on the next working day. Compare failed requests, slow requests, the oldest waiting job, failed emails, paid orders without access, payments that count twice, and videos that fail.
8. **Finish.** Tag the commit. Write the client a short note: what is new, what is known to be missing, what is still switched off, and who agreed to go further.

## A change to the database

The old version still runs while the database changes, and it may have to come back. So first add, then use, and only a release later remove.

If the version before works with the new database, put this line into the migration, exactly so:

```sql
-- The version before still works with this.
```

Without it in every new migration, the job **never goes back by itself**. It only tells you. Write the line only if you ran the old version against the new database.

If the job cannot run at all, a person can change the database with `db:migrate --hosted`: [online-database.md](online-database.md).

## If the job stops

- **"The other partner approved" failed:** nothing was built. An approval after the merge counts too, if it is for the last commit of that pull request. Then start the job again.
- **"Change the database" failed:** nothing is new. Read the message, and repair it in a pull request.
- **"Deploy" failed:** the database is new and the site is old. That is fine for a while. Start the job again.
- **"Write the release down" failed:** the new version is live, but nobody watches it and the page does not know it. Watch it yourself, or go back by hand: [going-back.md](going-back.md).
- **"Watch" failed:** it says in words what it did. Both of you get an issue on GitHub.
