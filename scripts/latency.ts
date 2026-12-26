/** Reads the server's log lines and shows how slow each API route is: `pnpm --silent run latency < server.log`. */
import { createInterface } from "node:readline";
import { summarise } from "./latency/summary.ts";

const lines: string[] = [];
for await (const line of createInterface({ input: process.stdin })) lines.push(line);
const rows = summarise(lines);
if (rows.length === 0) console.log("No finished API requests in this log.");
else console.table(rows);
