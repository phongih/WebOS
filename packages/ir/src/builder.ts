/*
 * What every adapter needs to build a document honestly: evidence, interpretations and losses are
 * recorded next to the entity they are about, secrets are redacted on the way in, every empty
 * collection gets a stated reason, and the output order never depends on the crawl order.
 */
import { sha256 } from "./hash.js";
import { canonicalId } from "./ids.js";
import { redactSecrets } from "./secrets.js";
import { isEmpty } from "./validate.js";
import {
  COLLECTIONS,
  DOMAINS,
  IR_VERSION,
  SCHEMA_VERSION,
  type CanonicalWebsiteIR,
  type Coverage,
  type DomainName,
  type Evidence,
  type Interpretation,
  type Loss,
  type Manifest,
  type Site,
} from "./types.js";

export type CoverageDefaults = Record<DomainName, Record<string, Coverage>>;

const emptyDomain = (d: DomainName) => ({
  availability: "unknown" as const,
  coverage: {},
  ...Object.fromEntries(COLLECTIONS[d].map((c) => [c, c === "designTokens" ? {} : []])),
});

export class IRBuilder {
  readonly ir: CanonicalWebsiteIR;
  constructor(
    manifest: Omit<Manifest, "irVersion" | "schemaVersion">,
    site: Site,
    private readonly producedBy: string,
  ) {
    this.ir = {
      manifest: { irVersion: IR_VERSION, schemaVersion: SCHEMA_VERSION, ...manifest },
      site,
      ...(Object.fromEntries(DOMAINS.map((d) => [d, emptyDomain(d)])) as unknown as Pick<
        CanonicalWebsiteIR,
        DomainName
      >),
      extensions: {},
      provenance: {
        sources: [],
        evidence: [],
        interpretations: [],
        losses: [],
        transformationHistory: [],
      },
    };
  }

  source(kind: string, uri: string): string {
    const id = canonicalId("source", `${kind} ${uri}`, kind);
    if (!this.ir.provenance.sources.some((s) => s.id === id))
      this.ir.provenance.sources.push({ id, kind, uri });
    return id;
  }
  evidence(
    e: Omit<Evidence, "id" | "contentHash"> & { key: string; bytes?: string | Uint8Array },
  ): string {
    const { key, bytes, ...rest } = e;
    const id = canonicalId("evidence", `${rest.evidenceType} ${rest.method} ${key}`, "");
    if (!this.ir.provenance.evidence.some((x) => x.id === id))
      this.ir.provenance.evidence.push({
        id,
        ...rest,
        ...(bytes === undefined ? {} : { contentHash: `sha256:${sha256(bytes)}` }),
      });
    return id;
  }
  /** An adapter's reading of what it saw. Always `pending`: only a person can approve it. */
  interpret(i: Omit<Interpretation, "id" | "reviewStatus" | "producedBy">): void {
    this.ir.provenance.interpretations.push({
      id: canonicalId("interpretation", `${i.interpretationType} ${i.entityRef}`, ""),
      ...i,
      reviewStatus: "pending",
      producedBy: this.producedBy,
    });
  }
  loss(l: Omit<Loss, "id">): void {
    const id = canonicalId("loss", `${l.category} ${l.status} ${l.sourceRef} ${l.reason}`, "");
    if (!this.ir.provenance.losses.some((x) => x.id === id))
      this.ir.provenance.losses.push({ id, ...l });
  }

  finish(coverage: CoverageDefaults): CanonicalWebsiteIR {
    for (const d of DOMAINS) {
      const dom = this.ir[d];
      for (const c of COLLECTIONS[d]) {
        const empty = isEmpty(this.ir, d, c);
        const own = dom.coverage[c]; // said by the adapter about this website
        if (!empty) dom.coverage[c] = { ...own, availability: "present" };
        else dom.coverage[c] ??= coverage[d]?.[c] as Coverage; // the profile's standing reason
        if (!dom.coverage[c]) delete dom.coverage[c];
      }
      const states = Object.values(dom.coverage).map((x) => x.availability);
      dom.availability = states.includes("present")
        ? "present"
        : states.length && states.every((s) => s === states[0])
          ? states[0]!
          : "unknown";
    }
    // Redact anything that looks like a secret, and account for it (§22.4, §17.4).
    const clean = (v: unknown, path: string): unknown => {
      if (typeof v === "string") {
        // PostgreSQL's jsonb accepts neither NUL nor half a surrogate pair
        const r = redactSecrets(v.replaceAll("\0", "").toWellFormed());
        if (r.found.length)
          this.loss({
            sourceRef: path,
            targetRef: null,
            category: "site",
            status: "excluded_by_policy",
            reason: `Redacted: ${[...new Set(r.found)].join(", ")}`,
            impact: "medium",
          });
        return r.text;
      }
      if (Array.isArray(v))
        return v.map((x, i) => clean(x, `${path}[${(x as { id?: string } | null)?.id ?? i}]`));
      if (v && typeof v === "object")
        return Object.fromEntries(
          Object.entries(v).map(([k, x]) => [k, clean(x, path ? `${path}.${k}` : k)]),
        );
      return v;
    };
    for (const k of ["site", ...DOMAINS, "extensions"] as const)
      (this.ir as unknown as Record<string, unknown>)[k] = clean(this.ir[k], k);
    const { losses: _l, ...prov } = this.ir.provenance;
    Object.assign(this.ir.provenance, clean(prov, "provenance"));

    const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const d of DOMAINS)
      for (const c of COLLECTIONS[d]) {
        const v = (this.ir[d] as unknown as Record<string, unknown>)[c];
        if (Array.isArray(v)) (v as { id: string }[]).sort(byId);
      }
    for (const v of Object.values(this.ir.provenance)) (v as { id: string }[]).sort(byId);
    return this.ir;
  }
}
