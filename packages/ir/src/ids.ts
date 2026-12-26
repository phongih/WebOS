import { sha256 } from "./hash.js";

export const slugify = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

/**
 * Canonical ids (ADR-001): `<kind>:<readable>-<12 hex of the natural key>`. The natural key is
 * something every adapter can see (the URL path of a page, the URL of an asset), never a source
 * platform's own id — so two adapters give the same page the same id, and re-running gives the
 * same document. Unique within one snapshot; globally the key is (snapshotId, id).
 */
export function canonicalId(kind: string, naturalKey: string, readable = naturalKey): string {
  const r = slugify(readable);
  return `${kind}:${r ? `${r}-` : ""}${sha256(`${kind}\0${naturalKey}`).slice(0, 12)}`;
}

/** One spelling per page: no fragment, no tracking parameters, no trailing slash, sorted query. */
export function normalizePath(input: string | URL): string {
  const u = typeof input === "string" ? new URL(input, "http://x.invalid") : new URL(input.href);
  for (const k of [...u.searchParams.keys()])
    if (/^(utm_\w+|fbclid|gclid|msclkid|mc_[ce]id|_ga)$/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  let p = u.pathname.replace(/\/{2,}/g, "/").replace(/\/(index|default)\.(html?|php)$/i, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  try {
    p = encodeURI(decodeURI(p)); // same escaping whichever way the source wrote it
  } catch {
    /* malformed escape: keep as is */
  }
  return (p || "/") + u.search;
}
