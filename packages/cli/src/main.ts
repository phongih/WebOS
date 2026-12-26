/* webos-ir — extract, validate and compare IR documents from a terminal. Secrets come from the environment only. */
import { genericCrawler, recordingFetcher, safeFetcher, wordpressAdapter } from "@webos/adapters";
import { compareIR, contentHash, validateIR, type CanonicalWebsiteIR } from "@webos/ir";
import { assessCompatibility, TARGET_PROFILES } from "@webos/targets";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const USAGE = `webos-ir extract <url> --adapter crawler|wordpress [--out ir.json] [--record rec.json]
                 [--max-pages 200] [--delay 200] [--allow-private]
webos-ir validate <ir.json>
webos-ir compare <a.json> <b.json> [--mode adapters|snapshots]
webos-ir assess <ir.json>
WEBOS_WP_BASIC=user:application-password  authorizes the wordpress adapter (sent to that website only)`;
const {
  positionals: [cmd, a, b],
  values: v,
} = parseArgs({
  allowPositionals: true,
  options: {
    adapter: { type: "string", default: "crawler" },
    out: { type: "string" },
    record: { type: "string" },
    mode: { type: "string", default: "snapshots" },
    "max-pages": { type: "string", default: "200" },
    delay: { type: "string", default: "200" },
    "allow-private": { type: "boolean", default: false },
  },
});
const load = async (p: string) => JSON.parse(await readFile(p, "utf8")) as CanonicalWebsiteIR;
const report = (ir: unknown) => {
  const r = validateIR(ir);
  console.log(r.valid ? "VALID" : "INVALID", r.counts, r.layers);
  for (const f of r.findings)
    console.log(`  ${f.severity.padEnd(7)} ${f.layer}/${f.code}: ${f.message}`);
  if (!r.valid) process.exitCode = 1;
};

if (cmd === "extract" && a) {
  const basic = v.adapter === "wordpress" ? process.env.WEBOS_WP_BASIC : undefined;
  const rec = recordingFetcher(
    safeFetcher({
      allowPrivate: v["allow-private"],
      delayMs: Number(v.delay),
      ...(basic
        ? {
            originHeaders: {
              origin: new URL(a).origin,
              headers: { authorization: `Basic ${Buffer.from(basic).toString("base64")}` },
            },
          }
        : {}),
    }),
  );
  const adapter =
    v.adapter === "wordpress" ? wordpressAdapter({ authorized: !!basic }) : genericCrawler;
  const ir = await adapter.extract(
    await adapter.inspect(
      { url: a, projectId: randomUUID() },
      { fetcher: rec, maxPages: Number(v["max-pages"]) },
    ),
  );
  if (v.out) await writeFile(v.out, JSON.stringify(ir, null, 2));
  if (v.record) await writeFile(v.record, JSON.stringify(rec.recording, null, 1));
  console.log(
    `${ir.manifest.sourceAdapter.name}: ${ir.structure.pages.length} pages, ${ir.structure.routes.length} routes, ${ir.content.entries.length} entries, ${ir.provenance.losses.length} losses`,
    contentHash(ir),
  );
  report(ir);
} else if (cmd === "validate" && a) report(await load(a));
else if (cmd === "compare" && a && b)
  console.log(
    JSON.stringify(compareIR(await load(a), await load(b), v.mode as "adapters"), null, 2),
  );
else if (cmd === "assess" && a) {
  const ir = await load(a);
  for (const p of TARGET_PROFILES) console.log(JSON.stringify(assessCompatibility(ir, p), null, 2));
} else {
  console.error(USAGE);
  process.exitCode = 2;
}
