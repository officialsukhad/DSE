import type { FilePurpose } from "../../contracts/materials";

/** Pictures that many people see. What a student hands in stays exactly as it was taken. */
const seenByMany: readonly FilePurpose[] = ["sitePicture", "questionPicture"];
/** Twice the width of the widest place on the site, for sharp screens. */
const longestSide = 2400;
const quality = 0.9;

/** Its size when the longer side may be at most `longestSide`. A small picture stays as it is. */
export function fitted(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, longestSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The same picture as WebP, which is much smaller. It also loses what a camera writes into a photo, such as the place.
 * The file itself is sent when it is not smaller, or when this browser cannot do it.
 */
export async function smallerPicture(purpose: FilePurpose, file: File, type: string): Promise<File> {
  if (!seenByMany.includes(purpose) || (type !== "image/jpeg" && type !== "image/png")) return file;
  try {
    const picture = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    Object.assign(canvas, fitted(picture.width, picture.height));
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const made = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    // A browser that cannot write WebP makes a PNG instead.
    if (made?.type !== "image/webp" || made.size >= file.size) return file;
    return new File([made], `${file.name.replace(/\.\w{1,5}$/, "")}.webp`, { type: made.type });
  } catch {
    // The server says what is wrong with a file that is not a picture.
    return file;
  }
}
