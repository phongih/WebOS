import { createHash } from "node:crypto";
import type { CanonicalWebsiteIR } from "./types.js";

export const sha256 = (v: string | Uint8Array): string =>
  createHash("sha256").update(v).digest("hex");

/** JSON with object keys sorted, so equal values hash equally. */
export function stableJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
    .join(",")}}`;
}

/**
 * Hash of what the document says about the website. The parts that change on every run even when
 * the website does not (snapshot id, clock times, hashes of raw responses, which carry nonces) are
 * left out, so "identical inputs produce equivalent outputs" (§2 Deterministic) can be checked by
 * comparing two strings. `documentHash` covers everything and is what storage relies on.
 */
export function contentHash(ir: CanonicalWebsiteIR): string {
  const { snapshotId: _s, generatedAt: _g, ...manifest } = ir.manifest;
  const evidence = ir.provenance.evidence.map(({ capturedAt: _c, contentHash: _h, ...e }) => e);
  const transformationHistory = ir.provenance.transformationHistory.map(({ at: _a, ...t }) => t);
  const provenance = { ...ir.provenance, evidence, transformationHistory };
  return `sha256:${sha256(stableJson({ ...ir, manifest, provenance }))}`;
}

export const documentHash = (ir: CanonicalWebsiteIR): string => `sha256:${sha256(stableJson(ir))}`;
