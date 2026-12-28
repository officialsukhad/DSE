# Going back to the version before

**No hosting is set up yet.** The part that happens by itself is built and tried with a stand-in. It starts to work when the release job is written for the hosting ([releasing.md](releasing.md)).

**Stay calm. Going back does not lose anybody's data.** It changes the site, never the database.

## It happens by itself once

For 15 minutes after a release, the job looks every 30 seconds. After three bad looks in a row it puts the version before back, tells you both, and stops. If that one fails as well, it does nothing more.

It does **not** go back if the new database is too new for the old version, if there is no version before, or if the version before already came back once. Then it only tells you.

## By hand

1. Tell the other person: "I am going back." Only one of you does it.
2. Open the page Releases. Does the live version have migrations that the version before cannot live with? If you are not sure, do not go back. Pause the sale (page Launch, Pause) or make the site read-only (Settings), and repair it forwards.
3. On the hosting's own page, put back the version with the identifier of the release before. Write the exact steps here once there is a hosting, and try them with `staging`.
4. Open the site in a private window, in both languages. Sign in. Open a course.
5. Write a fault on the page Launch, so that nobody releases the same thing again.

The page Releases still shows the newer one as live, because only the job writes there. Say so in the fault.

**Do settings go back too?** Some hostings keep a version together with its settings of that time. Then an old version has the old key. Find out and write it here. See [settings-and-keys.md](settings-and-keys.md).

## When it is quiet again

Write down when it started, who noticed, what students saw, and one test that would have caught it. Rehearse this once every three months, and save it on the page Site health as a rehearsal, with the minutes.
