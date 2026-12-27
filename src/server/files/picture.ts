import "server-only";

/** The size as a person sees it, after turning. */
export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Takes out what a photo tells besides the picture: where and when it was taken, by which camera, by whom, and smaller
 * or second pictures inside it. Only the direction and the colours stay. It writes into `bytes`, and the length stays
 * the same, because the length was agreed before the file was sent.
 *
 * Null means that this is not a whole picture of its type. Then nothing of it may be kept.
 */
export function cleanPicture(bytes: Buffer, type: string): PictureSize | null {
  try {
    const size = cleaners[type]?.(bytes) ?? null;
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch (error) {
    // Reading past the end: it broke off.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

const cleaners: Record<string, (bytes: Buffer) => PictureSize | null> = { "image/jpeg": cleanJpeg, "image/png": cleanPng, "image/webp": cleanWebp };

const ascii = (bytes: Buffer, from: number, length: number) => bytes.toString("latin1", from, from + length);
/** The four ways of turning that also swap the sides. */
const seen = (width: number, height: number, turn: number): PictureSize => (turn >= 5 ? { width: height, height: width } : { width, height });

// ---- The direction, which is one number among everything that a camera writes ----

const tiffLength = 26;

/** From 1 to 8, where 1 is upright. Anything that cannot be read counts as upright. */
function turnIn(tiff: Buffer): number {
  if (tiff.length < 8) return 1;
  const order = ascii(tiff, 0, 4);
  const little = order === "II*\0";
  if (!little && order !== "MM\0*") return 1;
  const two = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (start + 2 > tiff.length) return 1;
  const entries = two(start);
  for (let entry = 0; entry < entries; entry += 1) {
    const at = start + 2 + entry * 12;
    if (at + 12 > tiff.length) return 1;
    if (two(at) !== 0x0112) continue;
    const turn = two(at + 8);
    return turn >= 1 && turn <= 8 ? turn : 1;
  }
  return 1;
}

/** Fills this part with nothing but the direction. */
function keepTurn(part: Buffer, turn: number): void {
  part.fill(0);
  if (turn === 1 || part.length < tiffLength) return;
  part.write("MM\0*", 0, "latin1");
  part.writeUInt32BE(8, 4);
  part.writeUInt16BE(1, 8);
  part.writeUInt16BE(0x0112, 10);
  part.writeUInt16BE(3, 12);
  part.writeUInt32BE(1, 14);
  part.writeUInt16BE(turn, 18);
}

// ---- JPEG ----

const exifSign = "Exif\0\0";
/** What a picture needs besides its data: its colours. */
const jpegKeeps: Readonly<Record<number, string>> = { 0xe2: "ICC_PROFILE\0", 0xee: "Adobe" };

function cleanJpeg(bytes: Buffer): PictureSize | null {
  if (bytes.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2;
  let turn = 1;
  let size: PictureSize | null = null;
  let hasData = false;
  for (;;) {
    if (bytes.readUInt8(at) !== 0xff) return null;
    // Any number of these may stand before a sign.
    while (bytes.readUInt8(at) === 0xff) at += 1;
    const sign = bytes.readUInt8(at);
    at += 1;
    if (sign === 0xd9) break;
    if (sign === 0x01 || (sign >= 0xd0 && sign <= 0xd7)) continue;
    const end = at + bytes.readUInt16BE(at);
    const from = at + 2;
    if (end < from || end > bytes.length) return null;
    const part = bytes.subarray(from, end);
    if (sign >= 0xe0 && sign <= 0xef) {
      if (sign === 0xe1 && ascii(part, 0, 6) === exifSign && turn === 1) {
        turn = turnIn(part.subarray(6));
        keepTurn(part.subarray(6), turn);
        if (turn === 1) part.fill(0);
      } else if (sign === 0xe0 && ascii(part, 0, 5) === "JFIF\0" && part.length >= 14) {
        // Up to here it holds the density. Then comes a small picture.
        part.fill(0, 12);
      } else if (ascii(part, 0, jpegKeeps[sign]?.length ?? 0) !== (jpegKeeps[sign] ?? "none")) {
        part.fill(0);
      }
    } else if (sign === 0xfe) {
      part.fill(0);
    } else if (sign >= 0xc0 && sign <= 0xcf && sign !== 0xc4 && sign !== 0xc8 && sign !== 0xcc) {
      size ??= { width: part.readUInt16BE(3), height: part.readUInt16BE(1) };
    }
    at = end;
    if (sign !== 0xda) continue;
    hasData = true;
    // The data runs until the next sign. 0xff00 is a value in it, and 0xffd0 to 0xffd7 only divide it.
    for (;;) {
      at = bytes.indexOf(0xff, at);
      if (at < 0 || at + 1 >= bytes.length) return null;
      const next = bytes[at + 1]!;
      if (next !== 0x00 && (next < 0xd0 || next > 0xd7)) break;
      at += 2;
    }
  }
  // A phone puts a second picture or a short film here.
  bytes.fill(0, at);
  return size && hasData ? seen(size.width, size.height, turn) : null;
}

// ---- PNG ----

const pngSign = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngKeeps = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "mDCV", "cLLI", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
function crcOf(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 0xff]! ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function cleanPng(bytes: Buffer): PictureSize | null {
  if (!bytes.subarray(0, 8).equals(pngSign)) return null;
  let at = 8;
  let turn = 1;
  let size: PictureSize | null = null;
  let hasData = false;
  for (;;) {
    const from = at + 8;
    const end = from + bytes.readUInt32BE(at);
    if (end + 4 > bytes.length) return null;
    const name = ascii(bytes, at + 4, 4);
    const part = bytes.subarray(from, end);
    if (size === null) {
      if (name !== "IHDR") return null;
      size = { width: part.readUInt32BE(0), height: part.readUInt32BE(4) };
    }
    hasData ||= name === "IDAT";
    if (!pngKeeps.has(name)) {
      const found = name === "eXIf" ? turnIn(part) : 1;
      keepTurn(part, found);
      if (found === 1) {
        // A name that every program may pass over.
        bytes.write("skIp", at + 4, "latin1");
      } else {
        turn = found;
      }
      bytes.writeUInt32BE(crcOf(bytes.subarray(at + 4, end)), end);
    }
    at = end + 4;
    if (name === "IEND") break;
  }
  bytes.fill(0, at);
  return hasData ? seen(size.width, size.height, turn) : null;
}

// ---- WebP ----

const webpKeeps = new Set(["VP8 ", "VP8L", "VP8X", "ICCP", "ALPH", "ANIM", "ANMF"]);

function cleanWebp(bytes: Buffer): PictureSize | null {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return null;
  const whole = 8 + bytes.readUInt32LE(4);
  if (whole > bytes.length) return null;
  let turn = 1;
  let size: PictureSize | null = null;
  let hasData = false;
  let flags = -1;
  for (let at = 12; at + 8 <= whole; ) {
    const name = ascii(bytes, at, 4);
    const from = at + 8;
    const end = from + bytes.readUInt32LE(at + 4);
    if (end > whole) return null;
    const part = bytes.subarray(from, end);
    if (name === "VP8X") {
      flags = from;
      size = { width: part.readUIntLE(4, 3) + 1, height: part.readUIntLE(7, 3) + 1 };
    } else if (name === "VP8L") {
      if (part.readUInt8(0) !== 0x2f) return null;
      const sides = part.readUInt32LE(1);
      size ??= { width: (sides & 0x3fff) + 1, height: ((sides >>> 14) & 0x3fff) + 1 };
    } else if (name === "VP8 ") {
      if (part.readUIntBE(3, 3) !== 0x9d012a) return null;
      size ??= { width: part.readUInt16LE(6) & 0x3fff, height: part.readUInt16LE(8) & 0x3fff };
    } else if (!webpKeeps.has(name)) {
      // Some programs write the sign of a JPEG in front.
      const tiff = ascii(part, 0, 6) === exifSign ? part.subarray(6) : part;
      const found = name === "EXIF" ? turnIn(tiff) : 1;
      if (found > 1) turn = found;
      keepTurn(part, found);
      if (found === 1) bytes.write("skip", at, "latin1");
    }
    hasData ||= name === "VP8 " || name === "VP8L" || name === "ANMF";
    // Each part ends at an even place.
    at = end + ((end - from) % 2);
  }
  // Which of the parts that were taken out it says it has: XMP, and Exif if no direction is left.
  if (flags >= 0) bytes[flags]! &= turn > 1 ? 0xfb : 0xf3;
  bytes.fill(0, whole);
  return size && hasData ? seen(size.width, size.height, turn) : null;
}
