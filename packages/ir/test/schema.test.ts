import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
const dir = new URL("../schemas/canonical-website-ir/1.0.0/", import.meta.url);
const files = readdirSync(dir);
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

it("has the modules of §23, all Draft 2020-12", () => {
  expect(files.sort()).toEqual(
    "assets behavior common content extensions identity integrations manifest presentation provenance root seo site structure"
      .split(" ")
      .map((n) => `${n}.schema.json`),
  );
  for (const f of files)
    expect(JSON.parse(read(f)).$schema).toBe("https://json-schema.org/draft/2020-12/schema");
});
it("the core names no CMS, framework or vendor (IR-003, IR-017)", () => {
  for (const f of files)
    expect(read(f)).not.toMatch(
      /wordpress|drupal|joomla|\bwix\b|squarespace|elementor|gutenberg|react|\bvue\b|next\.?js|angular|svelte|tailwind|shopify/i,
    );
});
it("no core object is open by accident (§23.2)", () => {
  const open: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.type === "object" && o.properties && o.additionalProperties !== false) open.push(path);
    if (o.additionalProperties === true) open.push(path);
    for (const [k, x] of Object.entries(o)) walk(x, `${path}/${k}`);
  };
  for (const f of files) walk(JSON.parse(read(f)), f);
  expect(open).toEqual([]);
});
