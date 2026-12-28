/** The owner of every table. Only migrations use it. */
export const migratorRole = "dse_migrator";
/** The web app's role. It owns nothing and cannot skip row rules. Migrations name it in their grants. */
export const requestRole = "dse_request";
/** Signs people in. The only role that can read password hashes, sessions and codes. */
export const signInRole = "dse_auth";
/** Records what the payment company says. The only role that can mark an order as paid. */
export const paymentsRole = "dse_payments";
/** Works through the outbox, and sends its emails. It cannot read or change money or access. */
export const jobsRole = "dse_jobs";
/** What the web server signs in as. The database ends their slow work. */
export const serverRoles = [requestRole, signInRole, paymentsRole, jobsRole] as const;
export const ourRoles: readonly string[] = [migratorRole, ...serverRoles];

const localHosts = ["localhost", "127.0.0.1", "[::1]"];

export const isLocalHost = ({ hostname }: URL): boolean => localHosts.includes(hostname);

type Source = Record<string, string | undefined>;

/**
 * Reads one connection setting and refuses anything but a database on this computer.
 * Its errors never contain the value.
 */
export function readLocalUrl(source: Source, name: string, role?: string): URL {
  const value = source[name];
  if (!value) throw new Error(`${name} is missing. See .env.example and .env.database.example.`);
  const url = URL.parse(value);
  if (!url || !/^postgres(ql)?:$/.test(url.protocol) || !/^\/\w+$/.test(url.pathname) || url.search) {
    throw new Error(`${name} must look like postgres://user:password@localhost:5432/database`);
  }
  if (!isLocalHost(url)) {
    throw new Error(`${name} is not on this computer. These commands only change a local database.`);
  }
  if (role && url.username !== role) throw new Error(`${name} must use the ${role} role`);
  if (!url.password) throw new Error(`${name} needs a password`);
  return url;
}

export interface LocalDatabase {
  /** A Postgres administrator. Only `bootstrap` uses it. */
  readonly admin: URL;
  readonly migration: URL;
  readonly runtime: URL;
  readonly signIn: URL;
  readonly payments: URL;
  readonly jobs: URL;
}

export function readLocalDatabase(source: Source): LocalDatabase {
  const admin = readLocalUrl(source, "ADMIN_DATABASE_URL");
  const migration = readLocalUrl(source, "MIGRATION_DATABASE_URL", migratorRole);
  const runtime = readLocalUrl(source, "DATABASE_URL", requestRole);
  const signIn = readLocalUrl(source, "AUTH_DATABASE_URL", signInRole);
  const payments = readLocalUrl(source, "PAYMENTS_DATABASE_URL", paymentsRole);
  const jobs = readLocalUrl(source, "JOBS_DATABASE_URL", jobsRole);
  const usesOneDatabase = [runtime, signIn, payments, jobs].every(
    ({ host, pathname }) => host === migration.host && pathname === migration.pathname,
  );
  if (!usesOneDatabase || admin.host !== migration.host) {
    throw new Error("The database settings must point to the same server, and all but the administrator's to the same database");
  }
  return { admin, migration, runtime, signIn, payments, jobs };
}

/** Where a command will act, without the password. */
export function targetLabel(url: URL): string {
  return `${url.host}${url.pathname} as ${url.username}`;
}
