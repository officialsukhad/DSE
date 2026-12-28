# The online database

How a person prepares it and changes it from their own computer. **None of this has been run at Neon yet.** It was tried with a Postgres 17 that takes only encrypted connections, with an administrator who has the same rights as Neon's.

Every command below asks for the database's address, shows the target without the password, and waits for the word `yes`. The address is typed each time and saved nowhere. In Neon, copy the **direct** address, without `-pooler` in its name.

## Once, for a new and empty database

1. In Neon, make the project (Postgres 17, Singapore) and copy the address of its owner, such as `neondb_owner`.
2. Make our five roles. Never make them in Neon's pages, because roles made there can skip the row rules.

   ```sh
   pnpm run db:bootstrap --hosted
   ```

   This makes new random passwords and writes the five addresses into `.env.hosted`, a file that only you can read and that Git ignores.
3. Type each address into the page where it belongs, then **delete `.env.hosted`**:

   | In the file | Goes to |
   | --- | --- |
   | `DATABASE_URL`, `AUTH_DATABASE_URL`, `PAYMENTS_DATABASE_URL`, `JOBS_DATABASE_URL` | The secret settings of the hosting. Use Neon's pooled address there: the same, with `-pooler` after the first part of the name. |
   | `RELEASE_DATABASE_URL` | GitHub, Settings, Secrets and variables, Actions, as `RELEASE_DATABASE_URL_STAGING` or `RELEASE_DATABASE_URL_PRODUCTION`. You also type it for the commands below, so keep it in a password manager. |

4. Make the tables. The first command tries everything and undoes it.

   ```sh
   pnpm run db:rehearse --hosted
   pnpm run db:migrate --hosted
   ```

5. Make the first Super admin. It then says how that person sets a password.

   ```sh
   pnpm run staff:first-admin someone@example.com --hosted
   ```

Running `db:bootstrap --hosted` again makes only roles that are missing, and never changes a password. It stops if a role has more rights than it should.

## Later changes of the tables

**Once the site is live, a release job is to change the database**, together with the new version of the site. See [releasing.md](releasing.md). That job waits for the hosting. It will also watch the site and can go back, which `db:migrate --hosted` does not. Use the command only while nobody uses the site, or when the job cannot run and both of you agree. Tell the other person first, and use the branch that will be deployed.

## Someone on the staff lost their app and backup codes

1. **Be sure that it is them.** Call them on a number you already have, or see them. An email or a chat message alone is not enough: this is what someone with a stolen password would ask for.
2. Run this. The reason is kept in the change history.

   ```sh
   pnpm run staff:reset-second-step someone@example.com "Lost their phone, called them back" --hosted
   ```

3. They are signed out everywhere. At the next sign-in they give their password and set up a new app. No email is sent, so tell them.

If another Super admin can still sign in, they can also take the person's access away until this is settled.
