import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A NEXT_PUBLIC_* read is inlined only when the variable exists at build time; otherwise the
// browser reads an empty process.env and the flag is silently false (AF-R077: web vitals never sent).
function clientFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return clientFiles(path);
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
    return /^["']use client["']/.test(readFileSync(path, "utf8")) ? [path] : [];
  });
}

describe("client components and public env flags", () => {
  it("gate NEXT_PUBLIC_* flags on the server, never in a client component", () => {
    const files = clientFiles("src");
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter(file => /process\.env\.NEXT_PUBLIC_/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
