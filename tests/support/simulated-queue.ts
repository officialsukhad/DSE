import { createHash, createHmac } from "node:crypto";

/** The signature that Upstash puts on a message, in the form its documentation gives. `changes` make a wrong one. */
export function signedByQueue(key: string, address: string, body: string, changes: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = {
    iss: "Upstash", sub: address, iat: now, nbf: now, exp: now + 300, jti: "made-up",
    body: createHash("sha256").update(body).digest("base64"), ...changes,
  };
  // The hash has the signs that are safe in an address, and keeps the filling at its end.
  if (!("body" in changes)) claims.body = claims.body.replaceAll("+", "-").replaceAll("/", "_");
  const token = `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}`;
  return `${token}.${createHmac("sha256", key).update(token).digest("base64url")}`;
}
