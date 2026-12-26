/*
 * Semantic comparison of two IR documents (ADR-002 §4: a separate step, never part of extraction).
 *  - adapters: two ways of looking at the same website. What only one side has is explained by the
 *    other side's coverage; what both have must agree.
 *  - snapshots: the same website at two times. What only one side has was added or removed.
 */
import { collection } from "./validate.js";
import type { CanonicalWebsiteIR, DomainName, Entity } from "./types.js";

export type CompareMode = "adapters" | "snapshots";
export interface Difference {
  id: string;
  field: string;
  left: string;
  right: string;
}
export interface KindComparison {
  kind: string;
  matched: number;
  agreeing: number;
  differences: Difference[];
  onlyLeft: string[];
  onlyRight: string[];
}
export interface ComparisonResult {
  mode: CompareMode;
  kinds: KindComparison[];
  /** Agreeing ÷ matched over every kind; null when nothing overlaps (never reported as 100 %). */
  agreement: number | null;
}

type Fields = Record<string, unknown>;
const text = (v: unknown) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
const lang = (l: string) => (l === "und" ? undefined : l);
const KINDS: { kind: string; domain: DomainName; c: string; fields: (e: never) => Fields }[] = [
  {
    kind: "page",
    domain: "structure",
    c: "pages",
    fields: (p: { title: string; locale: string; status: string }) => ({
      title: p.title,
      locale: lang(p.locale),
      status: p.status,
    }),
  },
  {
    kind: "route",
    domain: "structure",
    c: "routes",
    fields: (r: Fields) => ({
      path: r.path,
      // `unknown` / no target means "not read", which is a gap, not a disagreement
      targetType: r.targetType === "unknown" ? undefined : r.targetType,
      targetId: r.targetType === "page" && r.targetId ? r.targetId : undefined,
      httpStatus: r.httpStatus ?? undefined,
    }),
  },
  {
    kind: "entry",
    domain: "content",
    c: "entries",
    fields: (e: { title: string; locale: string; fields: Record<string, { value: unknown }> }) => ({
      title: e.title,
      locale: lang(e.locale),
      publishedAt:
        e.fields.publishedAt && new Date(String(e.fields.publishedAt.value)).toISOString(),
    }),
  },
  {
    kind: "asset",
    domain: "assets",
    c: "media",
    fields: (a: { assetType: string; filename: string; metadata?: { altText?: string } }) => ({
      assetType: a.assetType,
      filename: a.filename,
      altText: a.metadata?.altText || undefined,
    }),
  },
  {
    kind: "document",
    domain: "assets",
    c: "documents",
    fields: (a: Fields) => ({ filename: a.filename }),
  },
  {
    kind: "form",
    domain: "behavior",
    c: "forms",
    fields: (f: { fields: { name: string }[] }) => ({
      fields: f.fields.map((x) => x.name).join(", "),
    }),
  },
  {
    kind: "redirect",
    domain: "seo",
    c: "redirects",
    fields: (r: Fields) => ({ targetPath: r.targetPath, httpStatus: r.httpStatus }),
  },
  {
    kind: "integration",
    domain: "integrations",
    c: "services",
    fields: (i: Fields) => ({ integrationType: i.integrationType, provider: i.provider }),
  },
] as never;

export function compareIR(
  left: CanonicalWebsiteIR,
  right: CanonicalWebsiteIR,
  mode: CompareMode,
): ComparisonResult {
  const kinds = KINDS.map(({ kind, domain, c, fields }): KindComparison => {
    const L = collection(left, domain, c);
    const rest = new Map(collection(right, domain, c).map((e) => [e.id, e]));
    const bySource = new Map<string, Entity>();
    const keys = (e: Entity) =>
      (e.sourceRefs ?? []).map((s) => `${s.adapter}\0${s.entityType}\0${s.sourceId}`);
    if (mode === "snapshots")
      for (const e of rest.values()) for (const k of keys(e)) bySource.set(k, e);
    const out: KindComparison = {
      kind,
      matched: 0,
      agreeing: 0,
      differences: [],
      onlyLeft: [],
      onlyRight: [],
    };
    const unmatched: Entity[] = [];
    const pair = (a: Entity, b: Entity) => {
      rest.delete(b.id);
      out.matched++;
      const [fa, fb] = [fields(a as never), fields(b as never)];
      const before = out.differences.length;
      if (a.id !== b.id) out.differences.push({ id: a.id, field: "id", left: a.id, right: b.id });
      // A field one side did not see is a gap in coverage, not a disagreement.
      for (const f of Object.keys(fa))
        if (fa[f] !== undefined && fb[f] !== undefined && text(fa[f]) !== text(fb[f]))
          out.differences.push({ id: a.id, field: f, left: text(fa[f]), right: text(fb[f]) });
      if (out.differences.length === before) out.agreeing++;
    };
    // exact ids first, so a moved page never steals another page's match
    for (const a of L) {
      const b = rest.get(a.id);
      if (b) pair(a, b);
      else unmatched.push(a);
    }
    for (const a of unmatched) {
      const b = keys(a)
        .map((k) => bySource.get(k))
        .find((x) => x && rest.has(x.id));
      if (b) pair(a, b);
      else out.onlyLeft.push(a.id);
    }
    out.onlyRight = [...rest.keys()];
    return out;
  });
  const matched = kinds.reduce((n, k) => n + k.matched, 0);
  const agreeing = kinds.reduce((n, k) => n + k.agreeing, 0);
  return { mode, kinds, agreement: matched ? agreeing / matched : null };
}
