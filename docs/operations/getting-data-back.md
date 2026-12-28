# Getting data back

**First stop the damage, then copy, then repair.** Never repair in the live database without a copy.

1. **Make the site read-only**: Settings, Maintenance. Students can go on reading, and tests that are under way can be handed in.
2. **Write down the time** when it went wrong, in Hong Kong time.
3. **Do not delete anything**, also not what looks broken.

## Which way

| What happened | What to do |
| --- | --- |
| A few records are wrong or gone, and you know since when | In Neon, make a **branch** of the database as it was just before. It stands beside the live one. Look up the lost records there. Put them back by a reviewed change. |
| The whole database is wrong, or Neon itself is gone | Bring everything back into a **new, empty** database, as below. Then both of you decide to switch. |
| A file is gone, but its record is there | Take that file from the copy of the files. |
| The site is broken, the data is fine | This is the wrong page: [going-back.md](going-back.md). |

## The two commands

They need `pg_dump` and `pg_restore` of Postgres 17 or newer. They change nothing in the database they read.

```sh
pnpm run backup:make ./somewhere/new-folder
pnpm run backup:restore ./somewhere/new-folder new_name ./somewhere/new-files
```

`make` copies the database and the files, and writes down how many rows each table has, who may read what, and a fingerprint of every file. `restore` fills an empty place, compares all of it, and says "Everything is back and the same", or what differs. **If it says that something differs, do not use it.**

For the online database, a person adds `--hosted`, and types the address when asked:

- `backup:make <new folder> <folder with the files> --hosted`. The command never reads the online storage. Copy the files out of it first, with the storage company's own tool.
- `backup:restore <folder> <new files folder> --hosted`. The database must be empty and have the five roles, which `db:bootstrap --hosted` makes ([online-database.md](online-database.md)). The files are put into a folder. A person copies them into a new bucket.

**That folder holds everybody's data**: names, phones, essays, payments. Keep it encrypted, tell the other partner where it is, and delete it as soon as a newer one was tried.

## Before anybody uses what came back

What happened after the copy is not in it. In this order:

1. **New passwords for the five database roles.** A copy does not hold them. Put them into the settings, and point the site to the new database. Then look at `/api/v1/health`.
2. **The settings are those of the copy**, so the site may be open again. Pause the sale at once (Launch, Pause), and look at Maintenance. The next steps change data, so the site cannot stay read-only for them. Put a note on the site.
3. **People who asked to be deleted** since the copy are back. Delete them again. The list is in the change history of the old database, or in the list of privacy requests.
4. **Staff access** that was taken away since the copy is back. Compare the page Staff with what you know.
5. **Payments.** Compare with the payment company, on the page Finance. A payment that they have and we do not needs its order again. Never charge anybody again, and never refund only because a comparison differs.
6. **Emails** that waited at the time of the copy may go out a second time. Look at Failed emails.
7. **Answers and essays** saved since the copy are gone. Look which students were active, and tell them honestly. Do not guess marks.
8. Go on with the sale. Watch the page Site health for an hour.

## What Neon and the file storage need besides

- **Neon** can go back to a moment in the past only as far as the plan says. Check how many days that is, write it here, and try it once with staging. The commands above are for the day when Neon itself is the problem.
- **The file storage** is not chosen yet. Ask whether it can go back to an earlier moment. In any case, someone has to copy the bucket regularly to another place, and lock the copy against deletion.
- **Videos** at Bunny Stream are not in any copy. Keep the source files.

The page Site health has no figure for the age of the last copy yet, because nothing online makes one. Rehearse this page before launch and every three months, and save the rehearsal with its minutes.
