import "server-only";
import { createHash, createHmac } from "node:crypto";
import { CompanyRefused } from "../companies/guarded";
import { traced } from "../tracing";
import { uploadSeconds, type FileStorage, type Place } from "./storage";

export interface S3Settings {
  /** The address of the storage, without the bucket. */
  readonly endpoint: string;
  readonly bucket: string;
  readonly region: string;
  readonly keyId: string;
  readonly secret: string;
}

interface Signing extends Pick<S3Settings, "region" | "keyId" | "secret"> {
  readonly method: string;
  readonly url: URL;
  /** Everything that is signed besides the host. */
  readonly headers: Readonly<Record<string, string>>;
  readonly now: Date;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
/** Letters, digits and `-._~` stay as they are. JavaScript leaves four more signs alone. */
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
const unsigned = "UNSIGNED-PAYLOAD";

/** Version 4 of Amazon's signatures. Everything it signs is in `signing`. */
function signatureOf({ method, url, headers, now, region, keyId, secret }: Signing) {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`;
  const signed = Object.entries({ ...headers, host: url.host })
    .map(([name, value]) => [name.toLowerCase(), value.trim()] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([name]) => name).join(";");
  return {
    time,
    names,
    credential: `${keyId}/${scope}`,
    /** The query must be complete by now. */
    sign(): string {
      const query = [...url.searchParams].map(([name, value]) => `${encode(name)}=${encode(value)}`).sort().join("&");
      const request = [method, url.pathname, query, ...signed.map(([name, value]) => `${name}:${value}`), "", names, unsigned].join("\n");
      const text = ["AWS4-HMAC-SHA256", time, scope, sha256(request)].join("\n");
      const key = scope.split("/").reduce<string | Buffer>((last, part) => hmac(last, part), `AWS4${secret}`);
      return hmac(key, text).toString("hex");
    },
  };
}

/** An address that works without our key, for this one request and until it ends. */
export function signedAddress({ seconds, ...signing }: Signing & { readonly seconds: number }): string {
  const url = new URL(signing.url);
  const signature = signatureOf({ ...signing, url });
  for (const [name, value] of [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", signature.credential],
    ["X-Amz-Date", signature.time],
    ["X-Amz-Expires", String(seconds)],
    ["X-Amz-SignedHeaders", signature.names],
  ] as const) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set("X-Amz-Signature", signature.sign());
  return url.href;
}

/** Any private storage with the interface of Amazon S3. The bucket must be private. */
export function s3Storage({ endpoint, bucket, region, keyId, secret }: S3Settings): FileStorage {
  const urlOf = (place: Place) => new URL(`/${bucket}/${place}`, endpoint);

  async function send(method: string, place: Place, extra: Record<string, string> = {}, body?: Uint8Array<ArrayBuffer>): Promise<Response> {
    const url = urlOf(place);
    const now = new Date();
    const headers = { ...extra, "x-amz-content-sha256": unsigned, "x-amz-date": now.toISOString().replace(/[-:]|\.\d{3}/g, "") };
    const signature = signatureOf({ method, url, headers, now, region, keyId, secret });
    return fetch(url, {
      method,
      headers: {
        ...headers,
        Authorization: `AWS4-HMAC-SHA256 Credential=${signature.credential}, SignedHeaders=${signature.names}, Signature=${signature.sign()}`,
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  }
  /** What the storage said can hold an address, so the error does not repeat it. */
  async function refuse(response: Response): Promise<never> {
    await response.body?.cancel();
    const words = "The file storage refused a request";
    // Such as a file that is not there. It answered, so it works.
    throw response.status >= 400 && response.status < 500 && response.status !== 429 ? new CompanyRefused(words) : new Error(words);
  }

  return {
    uploadTo(place, { type, bytes }) {
      const now = new Date();
      // The browser adds the length by itself, and a page cannot change it. The storage refuses any other.
      const signed = { "content-type": type, "content-length": String(bytes) };
      return {
        kind: "put",
        url: signedAddress({ method: "PUT", url: urlOf(place), headers: signed, now, region, keyId, secret, seconds: uploadSeconds }),
        headers: { "Content-Type": type },
        expiresAt: new Date(now.getTime() + uploadSeconds * 1000).toISOString(),
      };
    },
    sizeOf: (place) =>
      traced("storage.size", async () => {
        const response = await send("HEAD", place);
        if (response.status === 404) return null;
        if (!response.ok) return refuse(response);
        return Number(response.headers.get("Content-Length"));
      }),
    copy: (from, to) =>
      traced("storage.copy", async () => {
        const response = await send("PUT", to, { "x-amz-copy-source": urlOf(from).pathname });
        // It can answer 200 and then say in the text that the copy failed.
        if (!response.ok) return refuse(response);
        if (!(await response.text()).includes("<CopyObjectResult")) throw new Error("The file storage did not copy a file");
      }),
    write: (place, bytes, type) =>
      traced("storage.write", async () => {
        const response = await send("PUT", place, { "content-type": type }, bytes);
        if (!response.ok) return refuse(response);
        await response.body?.cancel();
      }),
    read: (place, range) =>
      traced("storage.read", async () => {
        const response = await send("GET", place, range ? { range: `bytes=${range.from}-${range.to}` } : {});
        if (response.status !== (range ? 206 : 200) || !response.body) return refuse(response);
        return response.body;
      }),
    remove: (place) =>
      traced("storage.remove", async () => {
        const response = await send("DELETE", place);
        if (!response.ok && response.status !== 404) return refuse(response);
        await response.body?.cancel();
      }),
  };
}
