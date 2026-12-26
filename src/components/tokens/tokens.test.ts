import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const colours = new Map(
  [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
);

function luminance(name: string): number {
  const hex = colours.get(name);
  if (!hex) throw new Error(`Unknown colour token: ${name}`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const surfaces = ["page", "cream", "sand", "blush", "hover"];
const everywhere = (name: string) => surfaces.map((surface) => [name, surface]);

describe("colour contrast (WCAG 2.2 AA)", () => {
  it.each([
    ...["text", "heading", "chocolate", "primary", "primary-hover", "warning-text"].flatMap(everywhere),
    ["heading", "sage"],
    ["heading", "peach"],
    ["danger", "page"],
    ["danger", "cream"],
    ["danger", "sand"],
    ["danger", "blush"],
    ["success", "page"],
    ["success", "cream"],
    ["success", "success-surface"],
    ["text-muted", "page"],
    ["text-muted", "cream"],
    ["text-muted", "hover"],
    ["on-primary", "primary"],
    ["on-primary", "primary-hover"],
    ["on-dark", "chocolate"],
    ["on-dark", "deep-brown"],
  ])("%s text on %s reaches 4.5:1", (text, surface) => {
    expect(contrast(text!, surface!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ...["border-control", "focus", "warning"].flatMap(everywhere),
    ["focus-on-dark", "chocolate"],
    ["focus-on-dark", "deep-brown"],
    ["focus-on-dark", "primary"],
  ])(
    "%s on %s reaches 3:1",
    (line, surface) => {
      expect(contrast(line!, surface!)).toBeGreaterThanOrEqual(3);
    },
  );
});
