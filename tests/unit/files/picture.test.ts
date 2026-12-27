import { describe, expect, it, vi } from "vitest";
import { cleanPicture } from "../../../src/server/files/picture";

vi.mock("server-only", () => ({}));

/** Made by a program, 12 by 8. "Hidden" stands in each place where a camera or a program writes about the picture. */
const pictures = {
  jpeg1: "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",
  jpeg6p: "/9j/4AAQSkZJRgABAQAAAQABAAD/4QCWRXhpZgAATU0AKgAAAAgABAEPAAIAAAANAAAAPgESAAMAAAABAAYAAIglAAQAAAABAAAATJKGAAIAAAAMAAAAggAAAABIaWRkZW5DYW1lcmEAAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABqAAAAAAAAABYAAAABAAAAEQAAAAEAAAAeAAAAAUhpZGRlblBsYWNlAP/hAC9odHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvADx4PkhpZGRlblhtcDwveD7//gAPSGlkZGVuQ29tbWVudP/bAEMAAwICAwICAwMDAwQDAwQFCAUFBAQFCgcHBggMCgwMCwoLCw0OEhANDhEOCwsQFhARExQVFRUMDxcYFhQYEhQVFP/bAEMBAwQEBQQFCQUFCRQNCw0UFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFP/CABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABUBAQEAAAAAAAAAAAAAAAAAAAMH/9oADAMBAAIQAxAAAAGEuSaJ/8QAGBAAAgMAAAAAAAAAAAAAAAAAAAYDBCL/2gAIAQEAAQUCoqxCq4//xAAZEQABBQAAAAAAAAAAAAAAAAAABAUGEzL/2gAIAQMBAT8Bjbwrq0f/xAAZEQABBQAAAAAAAAAAAAAAAAACAAEDBDH/2gAIAQIBAT8BO5Meuv/EABcQAQADAAAAAAAAAAAAAAAAAAABIjL/2gAIAQEABj8CirD/xAAYEAACAwAAAAAAAAAAAAAAAAAAESHB0f/aAAgBAQABPyF2JDof/9oADAMBAAIAAwAAABD/AP/EABgRAAIDAAAAAAAAAAAAAAAAAABBASHw/9oACAEDAQE/EINFzP/EABYRAAMAAAAAAAAAAAAAAAAAAAABEf/aAAgBAgEBPxBjS//EABUQAQEAAAAAAAAAAAAAAAAAAAAR/9oACAEBAAE/EBVSf//ZSGlkZGVuRmlsbQ==",
  png8: "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAEXRFWHRBdXRob3IASGlkZGVuTmFtZap7U4AAAAARaVRYdFhNTAAAAAAASGlkZGVuWG1wvGDHAgAAAI5lWElmTU0AKgAAAAgABAEPAAIAAAANAAAAPgESAAMAAAABAAgAAIglAAQAAAABAAAATJKGAAIAAAAMAAAAggAAAABIaWRkZW5DYW1lcmEAAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABqAAAAAAAAABYAAAABAAAAEQAAAAEAAAAeAAAAAUhpZGRlblBsYWNlADoILF4AAAA0SURBVHicY2RgYBAhhFgY5BgYGBjxI7giJjwIWREzLoSmiAUrwlTEiomwKmJDQ7gUsSMjANSTAsge0ptrAAAAAElFTkSuQmCCSGlkZGVuVGFpbA==",
  webp6: "UklGRhABAABXRUJQVlA4WAoAAAAMAAAACwAABwAAVlA4IEoAAABwAgCdASoMAAgAAUAmJbACdLoB+AH4gAMx13tEAP799GVnG5Mo7BiRYfe3/8qS/w3bLSmN0/mdYfa92iDKBP0ep2Y/7uEM9yAAAEVYSUaOAAAATU0AKgAAAAgABAEPAAIAAAANAAAAPgESAAMAAAABAAYAAIglAAQAAAABAAAATJKGAAIAAAAMAAAAggAAAABIaWRkZW5DYW1lcmEAAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABqAAAAAAAAABYAAAABAAAAEQAAAAEAAAAeAAAAAUhpZGRlblBsYWNlAFhNUCAJAAAASGlkZGVuWG1wAA==",
  webp1l: "UklGRi4AAABXRUJQVlA4TCIAAAAvC8ABALkyRPQ/dhHR/wBhtlFJzp90rwMYigmICYDqYP0B",
};
const typeOf = (name: string) => `image/${/^[a-z]+/.exec(name)![0]}`;
const take = (name: keyof typeof pictures) => Buffer.from(pictures[name], "base64");

describe("the hidden details of a picture", () => {
  it.each([
    ["jpeg1", { width: 12, height: 8 }],
    ["jpeg6p", { width: 8, height: 12 }],
    ["png8", { width: 8, height: 12 }],
    ["webp6", { width: 8, height: 12 }],
    ["webp1l", { width: 12, height: 8 }],
  ] as const)("are gone from %s, which keeps its length, its size and its direction", (name, size) => {
    const bytes = take(name);
    const { length } = bytes;
    expect(cleanPicture(bytes, typeOf(name))).toEqual(size);
    expect(bytes).toHaveLength(length);
    expect(bytes.includes("Hidden")).toBe(false);
    // Doing it again changes nothing.
    const again = Buffer.from(bytes);
    expect(cleanPicture(again, typeOf(name))).toEqual(size);
    expect(again.equals(bytes)).toBe(true);
  });

  it("are looked for in every picture that could be shown, so a broken one is refused", () => {
    for (const name of Object.keys(pictures) as (keyof typeof pictures)[]) {
      expect(cleanPicture(take(name).subarray(0, 40), typeOf(name)), name).toBeNull();
      expect(cleanPicture(Buffer.from("made up"), typeOf(name)), name).toBeNull();
      expect(cleanPicture(Buffer.alloc(0), typeOf(name)), name).toBeNull();
    }
    expect(cleanPicture(take("png8"), "image/jpeg")).toBeNull();
    expect(cleanPicture(take("png8"), "application/pdf")).toBeNull();
  });

  it("cannot make the server run for ever, or fail in an unknown way", () => {
    // Every single byte wrong, one after the other.
    for (const name of ["jpeg6p", "png8", "webp6"] as const) {
      const whole = take(name);
      for (let at = 0; at < whole.length; at += 1) {
        for (const value of [0, 0xff]) {
          const bytes = Buffer.from(whole);
          bytes[at] = value;
          const size = cleanPicture(bytes, typeOf(name));
          if (size) expect(size.width * size.height).toBeGreaterThan(0);
        }
      }
    }
  });
});
