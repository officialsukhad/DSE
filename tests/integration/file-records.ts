import { newFileResponseSchema, fileSchema, type FilePurpose, type FileRecord } from "../../src/contracts/materials";
import type { Browser } from "./browser";
import { read } from "./publishing-people";

export const pdf = (words = "made up") => Buffer.from(`%PDF-1.7\n${words}\n%%EOF\n`);
export const png = (words = "made up") => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(words)]);

export interface Sent {
  readonly purpose: FilePurpose;
  readonly name?: string;
  readonly type?: string;
  readonly bytes?: Buffer;
}
const typeOf = (purpose: FilePurpose) => (purpose === "questionPicture" || purpose === "doubtPicture" ? "image/png" : purpose === "questionImport" ? "text/csv" : "application/pdf");

export function startFile(browser: Browser, { purpose, type = typeOf(purpose), bytes = type === "image/png" ? png() : pdf(), name = "made-up" }: Sent, key?: string) {
  return read(newFileResponseSchema, browser, "POST /files", { purpose, name, type, bytes: bytes.length }, { key });
}

export const sendBytes = (browser: Browser, id: string, bytes: Buffer) =>
  browser.send("PUT /files/[id]/bytes", bytes, { id, headers: { "Content-Type": "application/octet-stream" } });

/** Through every step, as the page does. */
export async function sendFile(browser: Browser, sent: Sent): Promise<FileRecord> {
  const { file } = await startFile(browser, sent);
  const bytes = sent.bytes ?? (file.type === "image/png" ? png() : pdf());
  const response = await sendBytes(browser, file.id, bytes);
  if (!response.ok) throw new Error(`The bytes were refused with ${response.status}`);
  return read(fileSchema, browser, "POST /files/[id]/complete", undefined, { id: file.id });
}
