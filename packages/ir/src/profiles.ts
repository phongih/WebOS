import type { DomainName, ExtractionProfile } from "./types.js";

/**
 * What a profile may claim to be ABSENT (§3.2, §19.4). Seeing nothing is not proof: a public
 * crawl that meets no login page cannot say there is no user system. A collection that is not
 * listed here may only be `unknown`, `unsupported` or `not_applicable` when it is empty.
 */
type Claims = Partial<Record<DomainName, readonly string[]>>;
const PUBLIC_API: Claims = { content: ["types", "taxonomies"] };
const FULL: Claims = {
  structure: ["pages", "routes", "navigation", "templates"],
  content: ["types", "entries", "taxonomies", "relationships"],
  assets: ["media", "documents", "assetRelationships"],
  identity: ["userProfiles", "roles", "permissionModels"],
  seo: ["metadata", "redirects", "canonicalUrls", "structuredData"],
};
export const MAY_CLAIM_ABSENT: Record<ExtractionProfile, Claims> = {
  public_crawl: {},
  authenticated_browser: {},
  source_api: PUBLIC_API,
  database_full: FULL,
  filesystem_full: { structure: ["templates"] },
  hybrid_full: { ...FULL, behavior: ["forms", "workflows", "businessRules"] },
};
export const mayClaimAbsent = (p: ExtractionProfile, d: DomainName, collection: string): boolean =>
  MAY_CLAIM_ABSENT[p]?.[d]?.includes(collection) ?? false;

/** Only a profile that reads the whole source can produce a `complete` document. */
export const COMPLETE_PROFILES: readonly ExtractionProfile[] = ["hybrid_full"];
