import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";

/** Another name for this computer, which our settings do not take for a local database. */
const host = "127.0.0.2";

/** A door to the test database that is encrypted, as online. Production refuses to start with any other. Needs `openssl`. */
export async function startEncryptedDatabase(real: URL) {
  const folder = mkdtempSync(join(tmpdir(), "dse-certificate-"));
  const [key, certificate] = [join(folder, "key.pem"), join(folder, "certificate.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=made-up", "-addext", `subjectAltName=IP:${host}`, "-keyout", key, "-out", certificate], { stdio: "ignore" });
  const secret = { key: readFileSync(key), cert: readFileSync(certificate) };
  const open = new Set<Socket>();
  let isWorking = true;
  const server = createServer((socket) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket)).on("error", () => undefined);
    if (!isWorking) return void socket.destroy();
    // Postgres first asks in 8 bytes whether it may encrypt, and `S` is a yes.
    socket.once("data", () => {
      socket.write("S");
      const inside = new TLSSocket(socket, { isServer: true, ...secret });
      const database = connect(Number(real.port || 5432), real.hostname);
      inside.on("error", () => database.destroy()).on("close", () => database.destroy());
      database.on("error", () => inside.destroy());
      inside.pipe(database).pipe(inside);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const { port } = server.address() as { port: number };
  return {
    /** For `NODE_EXTRA_CA_CERTS` of the site that uses it. */
    certificate,
    /** The same login, by way of this door. */
    through(url: URL): string {
      const changed = new URL(url);
      changed.hostname = host;
      changed.port = String(port);
      return changed.href;
    },
    /** With `false`, as if the database had gone. */
    setWorking(working: boolean) {
      isWorking = working;
      if (!working) for (const socket of open) socket.destroy();
    },
    async stop() {
      for (const socket of open) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
