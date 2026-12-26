/**
 * Fails if a file that the build sends to browsers contains a server setting's name or value.
 * Build first with a made-up value in at least one setting, then run this with the same settings.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

const minimumValueLength = 12;
const pageFiles = [".html", ".rsc", ".body", ".meta"];

const names = [...readFileSync(".env.example", "utf8").matchAll(/^(\w+)=/gm)]
  .map((match) => match[1])
  .filter((name) => !name.startsWith("NEXT_PUBLIC_"));
const values = names.filter((name) => (process.env[name]?.length ?? 0) >= minimumValueLength);

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!existsSync(".next/static")) fail("No build found. Run `pnpm run build` first.");
if (values.length === 0) fail(`Set at least one of ${names.join(", ")} to a made-up marker value.`);

const list = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

const files = [
  ...list(".next/static"),
  ...list(".next/server/app").filter((file) => pageFiles.includes(extname(file))),
];

const leaks = files.flatMap((file) => {
  const text = readFileSync(file, "utf8");
  return [
    ...names.filter((name) => text.includes(name)).map((name) => `${file} contains the name ${name}`),
    ...values
      .filter((name) => text.includes(process.env[name]))
      .map((name) => `${file} contains the value of ${name}`),
  ];
});

if (leaks.length > 0) fail(`Server settings reached the browser:\n${leaks.join("\n")}`);
console.log(`Checked ${files.length} browser files for ${names.join(", ")}. None found.`);
