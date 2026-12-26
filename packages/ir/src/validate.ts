/*
 * The seven validation layers of §21.1. JSON Schema answers "is this shaped like an IR?"; the other
 * six answer "may the transformation engine trust it?" (ADR-001: schema validator + semantic engine).
 */
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import assets from "../schemas/canonical-website-ir/1.0.0/assets.schema.json" with { type: "json" };
import behavior from "../schemas/canonical-website-ir/1.0.0/behavior.schema.json" with { type: "json" };
import common from "../schemas/canonical-website-ir/1.0.0/common.schema.json" with { type: "json" };
import content from "../schemas/canonical-website-ir/1.0.0/content.schema.json" with { type: "json" };
import extensions from "../schemas/canonical-website-ir/1.0.0/extensions.schema.json" with { type: "json" };
import identity from "../schemas/canonical-website-ir/1.0.0/identity.schema.json" with { type: "json" };
import integrations from "../schemas/canonical-website-ir/1.0.0/integrations.schema.json" with { type: "json" };
import manifest from "../schemas/canonical-website-ir/1.0.0/manifest.schema.json" with { type: "json" };
import presentation from "../schemas/canonical-website-ir/1.0.0/presentation.schema.json" with { type: "json" };
import provenance from "../schemas/canonical-website-ir/1.0.0/provenance.schema.json" with { type: "json" };
import root from "../schemas/canonical-website-ir/1.0.0/root.schema.json" with { type: "json" };
import seo from "../schemas/canonical-website-ir/1.0.0/seo.schema.json" with { type: "json" };
import site from "../schemas/canonical-website-ir/1.0.0/site.schema.json" with { type: "json" };
import structure from "../schemas/canonical-website-ir/1.0.0/structure.schema.json" with { type: "json" };
import { COMPLETE_PROFILES, mayClaimAbsent } from "./profiles.js";
import { findSecret, SECRET_KEY_NAME } from "./secrets.js";
import {
  COLLECTIONS,
  DOMAINS,
  SCHEMA_VERSION,
  type CanonicalWebsiteIR,
  type DomainName,
  type Entity,
  type NavigationItem,
} from "./types.js";

export const LAYERS = [
  "compatibility",
  "schema",
  "structural",
  "semantic",
  "provenance",
  "completeness",
  "security",
] as const;
export type Layer = (typeof LAYERS)[number];
export type Severity = "error" | "warning" | "info";
export interface Finding {
  layer: Layer;
  severity: Severity;
  code: string;
  message: string;
  path?: string;
}
export interface IRValidationResult {
  valid: boolean;
  counts: Record<Severity, number>;
  /** A layer that could not run (the document is not shaped like an IR) is `skipped`, never `passed`. */
  layers: Record<Layer, "passed" | "warning" | "failed" | "skipped">;
  findings: Finding[];
}

let compiled: ValidateFunction | null = null;
function schemaValidator(): ValidateFunction {
  if (compiled) return compiled;
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    strictTypes: false,
    strictRequired: false,
  });
  addFormats.default(ajv);
  for (const s of [
    common,
    manifest,
    site,
    structure,
    content,
    presentation,
    assets,
    behavior,
    identity,
    integrations,
    seo,
    extensions,
    provenance,
  ])
    ajv.addSchema(s);
  return (compiled = ajv.compile(root));
}

type Add = (severity: Severity, code: string, message: string, path?: string) => void;
/** The entities of one collection (design tokens are values, not entities). */
export function collection(ir: CanonicalWebsiteIR, d: DomainName, c: string): Entity[] {
  const v = (ir[d] as unknown as Record<string, unknown>)[c];
  return Array.isArray(v) ? (v as Entity[]) : [];
}
export const isEmpty = (ir: CanonicalWebsiteIR, d: DomainName, c: string): boolean => {
  const v = (ir[d] as unknown as Record<string, unknown>)[c];
  return Array.isArray(v)
    ? v.length === 0
    : Object.values((v ?? {}) as Record<string, object>).every((g) => !Object.keys(g).length);
};
export function* entities(
  ir: CanonicalWebsiteIR,
): Generator<{ domain: DomainName; collection: string; entity: Entity }> {
  for (const domain of DOMAINS)
    for (const c of COLLECTIONS[domain])
      for (const entity of collection(ir, domain, c)) yield { domain, collection: c, entity };
}

function structuralLayer(ir: CanonicalWebsiteIR, add: Add): void {
  const kinds = new Map<string, string>();
  const declare = (id: string, kind: string) => {
    if (kinds.has(id)) add("error", "duplicate_id", `Duplicate canonical id ${id}`, id);
    kinds.set(id, kind);
  };
  for (const { collection: c, entity } of entities(ir)) declare(entity.id, c);
  const walkNav = (items: NavigationItem[], f: (i: NavigationItem) => void): void =>
    items.forEach((i) => (f(i), walkNav(i.children, f)));
  for (const n of ir.structure.navigation) walkNav(n.items, (i) => declare(i.id, "navigationItem"));
  for (const t of ir.structure.templates) t.regions.forEach((r) => declare(r.id, "region"));
  for (const f of ir.behavior.forms) f.fields.forEach((x) => declare(x.id, "formField"));
  for (const k of [
    "sources",
    "evidence",
    "interpretations",
    "losses",
    "transformationHistory",
  ] as const)
    ir.provenance[k].forEach((e) => declare(e.id, k));

  /** Every reference points at a declared entity of an allowed kind (§16.3). */
  const ref = (
    from: string,
    field: string,
    to: string | null | undefined,
    ...allowed: string[]
  ) => {
    if (to == null) return;
    const k = kinds.get(to);
    if (!k) add("error", "broken_reference", `${from}.${field} → ${to} does not exist`, from);
    else if (allowed.length && !allowed.includes(k))
      add("error", "wrong_reference_kind", `${from}.${field} → ${to} is a ${k}`, from);
  };
  const refs = (from: string, field: string, to: string[] | undefined, ...allowed: string[]) =>
    to?.forEach((x) => ref(from, field, x, ...allowed));

  for (const { entity } of entities(ir))
    refs(entity.id, "evidenceRefs", entity.evidenceRefs, "evidence");
  const { structure: S, content: C, presentation: P, assets: A, behavior: B, seo: E } = ir;
  for (const p of S.pages) {
    ref(p.id, "parentId", p.parentId, "pages");
    ref(p.id, "templateRef", p.templateRef, "templates");
    refs(p.id, "contentRefs", p.contentRefs, "entries");
  }
  const target = {
    page: ["pages"],
    content: ["entries"],
    taxonomy: ["taxonomies"],
    asset: ["media", "documents"],
    external: [],
    unknown: [],
  };
  for (const r of S.routes) ref(r.id, "targetId", r.targetId, ...target[r.targetType]);
  for (const n of S.navigation)
    walkNav(n.items, (i) => {
      ref(i.id, "targetId", i.targetId, "routes");
      if (i.targetType === "route" && !i.targetId)
        add("error", "missing_relationship", `${i.id} is a route item without a route`, i.id);
      if (i.targetType === "external" && !i.externalUrl)
        add("error", "missing_relationship", `${i.id} is external without a URL`, i.id);
    });
  for (const e of C.entries) {
    ref(e.id, "typeRef", e.typeRef, "types");
    refs(e.id, "taxonomyRefs", e.taxonomyRefs, "taxonomies");
    refs(e.id, "relationshipRefs", e.relationshipRefs, "relationships");
    refs(e.id, "assetRefs", e.assetRefs, "media", "documents");
  }
  for (const t of C.taxonomies) ref(t.id, "parentId", t.parentId, "taxonomies");
  for (const r of C.relationships) {
    ref(r.id, "fromId", r.fromId);
    ref(r.id, "toId", r.toId);
  }
  for (const c of P.components) {
    refs(c.id, "assetRefs", c.assetRefs, "media", "documents");
    refs(c.id, "childRefs", c.childRefs, "components");
  }
  for (const group of Object.values(P.designTokens))
    for (const [name, t] of Object.entries(group))
      refs(`designTokens.${name}`, "evidenceRefs", t.evidenceRefs, "evidence");
  for (const l of P.layouts) {
    ref(l.id, "pageRef", l.pageRef, "pages");
    refs(l.id, "componentRefs", l.componentRefs, "components");
  }
  for (const r of A.assetRelationships) {
    ref(r.id, "assetId", r.assetId, "media", "documents");
    ref(r.id, "entityId", r.entityId);
  }
  for (const f of B.forms) refs(f.id, "pageRefs", f.pageRefs, "pages");
  for (const i of B.interactions) refs(i.id, "entityRefs", i.entityRefs);
  for (const w of B.workflows)
    refs(
      w.id,
      "externalServices",
      w.externalServices,
      "services",
      "apis",
      "webhooks",
      "dependencies",
    );
  for (const u of ir.identity.userProfiles) refs(u.id, "roleRefs", u.roleRefs, "roles");
  for (const c of COLLECTIONS.integrations)
    for (const i of collection(ir, "integrations", c))
      refs(i.id, "pageRefs", (i as { pageRefs?: string[] }).pageRefs, "pages");
  for (const c of ["metadata", "canonicalUrls", "structuredData"] as const)
    for (const m of E[c]) ref(m.id, "targetId", m.targetId, "pages", "entries");
  for (const e of ir.provenance.evidence) ref(e.id, "sourceRef", e.sourceRef, "sources");
  for (const i of ir.provenance.interpretations) {
    ref(i.id, "entityRef", i.entityRef);
    refs(i.id, "evidenceRefs", i.evidenceRefs, "evidence");
  }
  for (const l of ir.provenance.losses) {
    ref(l.id, "targetRef", l.targetRef);
    refs(l.id, "evidenceRefs", l.evidenceRefs, "evidence");
  }

  const cycles = (kind: string, next: Map<string, string[]>) => {
    const state = new Map<string, 1 | 2>();
    for (const start of next.keys()) {
      if (state.has(start)) continue;
      const stack: [string, number][] = [[start, 0]];
      state.set(start, 1);
      while (stack.length) {
        const top = stack[stack.length - 1]!;
        const n = next.get(top[0])?.[top[1]++];
        if (n === undefined) {
          state.set(top[0], 2);
          stack.pop();
        } else if (state.get(n) === 1) add("error", "cycle", `Circular ${kind} at ${n}`, n);
        else if (!state.has(n)) {
          state.set(n, 1);
          stack.push([n, 0]);
        }
      }
    }
  };
  const parents = (xs: { id: string; parentId: string | null }[]) =>
    new Map(xs.map((x) => [x.id, x.parentId ? [x.parentId] : []]));
  cycles("page hierarchy", parents(S.pages));
  cycles("taxonomy hierarchy", parents(C.taxonomies));
  cycles("component tree", new Map(P.components.map((c) => [c.id, c.childRefs])));

  const seen = new Map<string, string>();
  for (const r of S.routes) {
    const shape = r.path.replace(/\{[^}]+\}/g, "{}");
    const other = seen.get(shape);
    if (other) add("error", "route_conflict", `${r.path} is claimed by ${other} and ${r.id}`, r.id);
    seen.set(shape, r.id);
  }
}

function semanticLayer(ir: CanonicalWebsiteIR, add: Add): void {
  const { site, structure, manifest: m } = ir;
  const locales = new Set(site.locales.map((l) => l.code));
  if (site.domains.filter((d) => d.isPrimary).length !== 1)
    add("error", "primary_domain", "Exactly one domain must be primary", "site.domains");
  if (site.locales.filter((l) => l.isDefault).length !== 1)
    add("error", "default_locale", "Exactly one locale must be the default", "site.locales");
  if (!locales.has(site.identity.primaryLocale))
    add(
      "error",
      "undeclared_locale",
      `Primary locale ${site.identity.primaryLocale} is not declared`,
      "site",
    );
  for (const l of site.identity.supportedLocales)
    if (!locales.has(l))
      add("error", "undeclared_locale", `Supported locale ${l} is not declared`, "site");
  for (const e of [...structure.pages, ...structure.routes, ...ir.content.entries])
    if (!locales.has(e.locale))
      add("error", "undeclared_locale", `${e.id} uses undeclared locale ${e.locale}`, e.id);
  const pages = new Map(structure.pages.map((p) => [p.id, p]));
  for (const r of structure.routes) {
    const p = r.targetType === "page" && r.targetId ? pages.get(r.targetId) : undefined;
    if (p && p.locale !== r.locale)
      add("error", "cross_locale", `${r.path} is ${r.locale} but its page is ${p.locale}`, r.id);
    if (r.basis === "inferred" && r.httpStatus !== null)
      add(
        "error",
        "inferred_status",
        `${r.path} was never requested but states HTTP ${r.httpStatus}`,
        r.id,
      );
  }
  for (const p of structure.pages) {
    const parent = p.parentId ? pages.get(p.parentId) : undefined;
    if (parent && parent.locale !== p.locale)
      add(
        "warning",
        "cross_locale",
        `${p.id} (${p.locale}) sits under ${parent.id} (${parent.locale})`,
        p.id,
      );
  }
  const groups = new Set<string>();
  for (const p of structure.pages)
    if (p.translationGroup) {
      const k = `${p.translationGroup}\0${p.locale}`;
      if (groups.has(k))
        add("error", "translation_group", `Two ${p.locale} pages in ${p.translationGroup}`, p.id);
      groups.add(k);
    }
  for (const d of DOMAINS)
    for (const c of COLLECTIONS[d]) {
      const cov = ir[d].coverage[c];
      const full = !isEmpty(ir, d, c);
      if (full && cov && cov.availability !== "present" && cov.availability !== "unknown")
        add(
          "error",
          "coverage_contradiction",
          `${d}.${c} has data but is marked ${cov.availability}`,
          `${d}.${c}`,
        );
      if (full && ir[d].availability !== "present")
        add(
          "error",
          "coverage_contradiction",
          `${d} has data but is marked ${ir[d].availability}`,
          d,
        );
      if (!full && cov?.availability === "present")
        add(
          "error",
          "coverage_contradiction",
          `${d}.${c} is marked present but is empty`,
          `${d}.${c}`,
        );
      const claimsAbsent =
        cov?.availability === "absent" || (!full && ir[d].availability === "absent");
      if (claimsAbsent && !mayClaimAbsent(m.extractionProfile, d, c))
        add(
          "error",
          "unprovable_absence",
          `${m.extractionProfile} cannot prove that ${d}.${c} is absent`,
          `${d}.${c}`,
        );
    }
  if (m.documentStatus === "complete" && !COMPLETE_PROFILES.includes(m.extractionProfile))
    add(
      "error",
      "false_completeness",
      `${m.extractionProfile} cannot produce a complete document`,
      "manifest",
    );
  for (const f of ir.behavior.forms)
    if (f.observation === "fully_observed" && f.submission.destination === null)
      add("error", "false_parity", `${f.id} is fully_observed without a known destination`, f.id);
}

function provenanceLayer(ir: CanonicalWebsiteIR, add: Add): void {
  const interpreted = new Set(ir.provenance.interpretations.map((i) => i.entityRef));
  for (const { entity: e } of entities(ir)) {
    if (!e.sourceRefs?.length && !e.evidenceRefs?.length && !interpreted.has(e.id))
      add("error", "no_provenance", `${e.id} cannot be traced to a source`, e.id);
    const inferred =
      e.observation === "inferred" ||
      (e as { basis?: string }).basis === "inferred" ||
      (e as { providerBasis?: string }).providerBasis === "inferred";
    if (inferred && !interpreted.has(e.id))
      add("error", "undeclared_inference", `${e.id} is inferred but has no interpretation`, e.id);
  }
  const human = new Set(
    ir.provenance.evidence.filter((e) => e.evidenceType === "human_input").map((e) => e.id),
  );
  for (const i of ir.provenance.interpretations) {
    if (i.reviewStatus !== "pending" && !i.evidenceRefs.some((r) => human.has(r)))
      add("error", "self_approved", `${i.id} is ${i.reviewStatus} without human evidence`, i.id);
    if (i.confidence < 0.5)
      add(
        "warning",
        "low_confidence",
        `${i.entityRef}: “${i.result}” at confidence ${i.confidence}`,
        i.entityRef,
      );
  }
}

function completenessLayer(ir: CanonicalWebsiteIR, add: Add): void {
  for (const d of DOMAINS)
    for (const c of COLLECTIONS[d]) {
      const cov = ir[d].coverage[c];
      if (isEmpty(ir, d, c) && !cov)
        add("error", "silent_gap", `${d}.${c} is empty and nothing says why`, `${d}.${c}`);
      if (cov && cov.availability !== "present" && !cov.reason)
        add(
          "error",
          "silent_gap",
          `${d}.${c} is ${cov.availability} without a reason`,
          `${d}.${c}`,
        );
    }
  const lost = new Set(ir.provenance.losses.map((l) => l.targetRef));
  for (const { entity: e } of entities(ir))
    if (e.availability === "unsupported" && !lost.has(e.id))
      add("error", "unrecorded_loss", `${e.id} is unsupported but has no loss record`, e.id);
  for (const a of [...ir.assets.media, ...ir.assets.documents])
    if (
      (a.acquisition.status === "failed" || a.acquisition.status === "restricted") &&
      !lost.has(a.id)
    )
      add("error", "unrecorded_loss", `${a.id} was not acquired but has no loss record`, a.id);
  const high = ir.provenance.losses.filter((l) => l.impact === "high").length;
  if (high)
    add(
      "warning",
      "high_impact_loss",
      `${high} high-impact losses need a decision`,
      "provenance.losses",
    );
  if (ir.manifest.documentStatus === "partial")
    add(
      "info",
      "partial_document",
      `Partial by nature of the ${ir.manifest.extractionProfile} profile`,
      "manifest",
    );
}

function securityLayer(ir: CanonicalWebsiteIR, add: Add): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === "string") {
      const kind = findSecret(v);
      if (kind) add("error", "secret", `Looks like a ${kind}`, path); // never echo the value
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (SECRET_KEY_NAME.test(k) && typeof x === "string" && x && x !== "[redacted]")
          add("error", "secret", `Field named ${k} holds a value`, `${path}.${k}`);
        walk(x, path ? `${path}.${k}` : k);
      }
  };
  walk(ir, "");
  const named = ir.identity.userProfiles.filter((u) => u.displayName).length;
  if (named)
    add("warning", "personal_data", `${named} user profiles carry a name`, "identity.userProfiles");
}

export function validateIR(doc: unknown): IRValidationResult {
  const findings: Finding[] = [];
  const ran = new Set<Layer>();
  const run = (layer: Layer, f: (add: Add) => void) => {
    ran.add(layer);
    f((severity, code, message, path) =>
      findings.push({ layer, severity, code, message, ...(path ? { path } : {}) }),
    );
  };
  const version = (doc as { manifest?: { schemaVersion?: unknown } } | null)?.manifest
    ?.schemaVersion;
  run("compatibility", (add) => {
    const parts = typeof version === "string" ? /^(\d+)\.(\d+)\./.exec(version) : null;
    const [major, minor] = SCHEMA_VERSION.split(".").map(Number) as [number, number, number];
    if (!parts)
      add(
        "error",
        "no_version",
        "The document does not declare its schema version",
        "manifest.schemaVersion",
      );
    else if (Number(parts[1]) !== major)
      add(
        "error",
        "unsupported_major",
        `Schema ${version} is not supported (this is ${SCHEMA_VERSION})`,
        "manifest.schemaVersion",
      );
    else if (Number(parts[2]) > minor)
      add(
        "warning",
        "newer_minor",
        `Schema ${version} is newer than ${SCHEMA_VERSION}`,
        "manifest.schemaVersion",
      );
  });
  if (!findings.some((f) => f.severity === "error")) {
    const check = schemaValidator();
    run("schema", (add) => {
      if (!check(doc))
        for (const e of (check.errors ?? []).slice(0, 200))
          add(
            "error",
            `schema_${e.keyword}`,
            `${e.message ?? "invalid"}${e.keyword === "additionalProperties" ? `: ${(e.params as { additionalProperty: string }).additionalProperty}` : ""}`,
            e.instancePath || "/",
          );
    });
    if (!findings.some((f) => f.severity === "error")) {
      const ir = doc as CanonicalWebsiteIR;
      run("structural", (a) => structuralLayer(ir, a));
      run("semantic", (a) => semanticLayer(ir, a));
      run("provenance", (a) => provenanceLayer(ir, a));
      run("completeness", (a) => completenessLayer(ir, a));
      run("security", (a) => securityLayer(ir, a));
      run("compatibility", (add) => {
        for (const [name, x] of Object.entries(ir.extensions))
          for (const dep of x.dependencies ?? [])
            if (!ir.extensions[dep])
              add("error", "missing_extension", `${name} needs ${dep}`, `extensions.${name}`);
      });
    }
  }
  const counts = { error: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  const layers = Object.fromEntries(
    LAYERS.map((l) => {
      const mine = findings.filter((f) => f.layer === l);
      return [
        l,
        !ran.has(l)
          ? "skipped"
          : mine.some((f) => f.severity === "error")
            ? "failed"
            : mine.some((f) => f.severity === "warning")
              ? "warning"
              : "passed",
      ];
    }),
  ) as IRValidationResult["layers"];
  return { valid: counts.error === 0, counts, layers, findings };
}
