/*
 * CanonicalWebsiteIR v1 — TypeScript view of schemas/canonical-website-ir/1.0.0.
 * The JSON Schema is the contract; these types only make it convenient. Adapter output is
 * validated against the schema in tests, so the two cannot drift silently.
 */
export type Availability = "present" | "absent" | "unknown" | "not_applicable" | "unsupported";
export type Observation =
  | "fully_observed"
  | "partially_observed"
  | "inferred"
  | "not_observed"
  | "unsupported";
export type Basis = "observed" | "inferred";
export type ExtractionProfile =
  | "public_crawl"
  | "authenticated_browser"
  | "source_api"
  | "database_full"
  | "filesystem_full"
  | "hybrid_full";
export type PublishStatus = "published" | "draft" | "scheduled" | "private" | "unknown";

export interface SourceRef {
  adapter: string;
  entityType: string;
  sourceId: string;
}
export interface Entity {
  id: string;
  sourceRefs?: SourceRef[];
  evidenceRefs?: string[];
  availability?: Availability;
  observation?: Observation;
}
export interface Coverage {
  availability: Availability;
  reason?: string;
}
export interface DomainHead {
  availability: Availability;
  reason?: string;
  coverage: Record<string, Coverage>;
}

export interface Manifest {
  irVersion: string;
  schemaVersion: string;
  snapshotId: string;
  projectId: string;
  sourcePlatform: { type: string; version: string | null; detectionMethod: string };
  sourceAdapter: { name: string; version: string };
  generatedAt: string;
  extractionProfile: ExtractionProfile;
  documentStatus: "partial" | "complete";
  startUrl?: string;
}
type Settings = Record<string, string | number | boolean>;
export interface Site {
  identity: {
    name: string;
    description?: string;
    primaryLocale: string;
    supportedLocales: string[];
  };
  domains: { hostname: string; protocol: "http" | "https"; isPrimary: boolean; port?: number }[];
  locales: { code: string; label?: string; isDefault: boolean }[];
  settings: { observed: Settings; inferred: Settings };
}

export interface Page extends Entity {
  title: string;
  slug?: string;
  locale: string;
  pageType: string;
  parentId: string | null;
  templateRef?: string | null;
  contentRefs: string[];
  translationGroup?: string;
  status: PublishStatus;
}
export interface Route extends Entity {
  path: string;
  pattern?: boolean;
  locale: string;
  targetType: "page" | "content" | "taxonomy" | "asset" | "external" | "unknown";
  targetId: string | null;
  httpStatus: number | null;
  isCanonical: boolean;
  basis: Basis;
}
export interface NavigationItem {
  id: string;
  label: string;
  targetType: "route" | "external" | "none";
  targetId: string | null;
  externalUrl?: string;
  visibility?: string;
  children: NavigationItem[];
}
export interface Navigation extends Entity {
  name: string;
  locale?: string;
  location?: string;
  items: NavigationItem[];
}
export interface Template extends Entity {
  name: string;
  templateType: string;
  regions: { id: string; role: string }[];
}
export interface Structure extends DomainHead {
  pages: Page[];
  routes: Route[];
  navigation: Navigation[];
  templates: Template[];
}

export type FieldValue =
  | {
      type: "rich_text";
      value: { format: "html" | "markdown" | "text"; content: string; truncated?: boolean };
    }
  | { type: "number"; value: number | null }
  | { type: "boolean"; value: boolean | null }
  | { type: "reference_list"; value: string[] }
  | { type: "json" | "unknown"; value: unknown }
  | {
      type:
        | "text"
        | "long_text"
        | "date"
        | "datetime"
        | "url"
        | "email"
        | "phone"
        | "image_ref"
        | "asset_ref"
        | "reference";
      value: string | null;
    };
export interface ContentType extends Entity {
  name: string;
  description?: string;
  fields?: { name: string; type: string }[];
}
export interface Entry extends Entity {
  typeRef: string;
  locale: string;
  title: string;
  slug?: string;
  status: PublishStatus;
  fields: Record<string, FieldValue>;
  taxonomyRefs: string[];
  relationshipRefs: string[];
  assetRefs: string[];
}
export interface Taxonomy extends Entity {
  taxonomyType: string;
  name: string;
  slug?: string;
  parentId: string | null;
  locale?: string;
}
export interface Relationship extends Entity {
  relationshipType: string;
  fromId: string;
  toId: string;
}
export interface Content extends DomainHead {
  types: ContentType[];
  entries: Entry[];
  taxonomies: Taxonomy[];
  relationships: Relationship[];
}

export interface Token {
  value: string;
  source: Basis;
  evidenceRefs?: string[];
}
export const TOKEN_GROUPS = [
  "colors",
  "typography",
  "spacing",
  "borders",
  "radius",
  "shadows",
  "breakpoints",
  "containerWidths",
] as const;
export type DesignTokens = Partial<Record<(typeof TOKEN_GROUPS)[number], Record<string, Token>>>;
export interface Component extends Entity {
  componentType: string;
  name: string;
  properties: Record<string, string | number | boolean | null>;
  assetRefs: string[];
  childRefs: string[];
}
export interface Layout extends Entity {
  pageRef: string;
  componentRefs: string[];
}
export interface ResponsiveRule extends Entity {
  condition: string;
  effect: string;
}
export interface Presentation extends DomainHead {
  designTokens: DesignTokens;
  components: Component[];
  layouts: Layout[];
  responsiveRules: ResponsiveRule[];
}

export interface Asset extends Entity {
  assetType: "image" | "video" | "audio" | "document" | "font" | "icon" | "other";
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
  dimensions?: { width: number; height: number };
  sourceLocation: { uri: string };
  acquisition: {
    status: "not_acquired" | "acquired" | "failed" | "restricted";
    objectRef?: string;
    reason?: string;
  };
  checksum?: { algorithm: "sha256"; value: string };
  metadata?: { altText?: string; caption?: string; title?: string };
}
export interface AssetRelationship extends Entity {
  assetId: string;
  entityId: string;
  role: string;
}
export interface Assets extends DomainHead {
  media: Asset[];
  documents: Asset[];
  assetRelationships: AssetRelationship[];
}

export interface Interaction extends Entity {
  interactionType: string;
  name: string;
  entityRefs?: string[];
  observation: Observation;
}
export interface Form extends Entity {
  name: string;
  purpose?: string;
  pageRefs?: string[];
  fields: {
    id: string;
    name: string;
    label?: string;
    fieldType: string;
    required: boolean;
    options?: string[];
  }[];
  submission: { method: "get" | "post" | "script" | "unknown"; destination: string | null };
  observation: Observation;
}
export interface Workflow extends Entity {
  name: string;
  trigger?: string;
  conditions?: string[];
  actions?: string[];
  externalServices?: string[];
  stateTransitions?: string[];
  errorHandling?: string;
  observation: Observation;
}
export interface BusinessRule extends Entity {
  name: string;
  statement: string;
  observation: Observation;
}
export interface Behavior extends DomainHead {
  interactions: Interaction[];
  forms: Form[];
  workflows: Workflow[];
  businessRules: BusinessRule[];
}

export interface Identity extends DomainHead {
  userProfiles: (Entity & { profileType: string; displayName?: string; roleRefs?: string[] })[];
  roles: (Entity & { name: string; description?: string })[];
  permissionModels: (Entity & { name: string; description?: string; authentication?: string })[];
}

export interface Integration extends Entity {
  integrationType: string;
  provider: string;
  providerBasis: Basis | "unknown";
  purpose: string;
  connection: {
    type: string;
    endpoint?: string;
    credentialStatus: "not_collected" | "not_required" | "unknown";
  };
  pageRefs?: string[];
}
export interface Integrations extends DomainHead {
  services: Integration[];
  apis: Integration[];
  webhooks: Integration[];
  dependencies: Integration[];
}

export interface SeoMetadata extends Entity {
  targetId: string;
  title?: string;
  description?: string;
  robots?: string;
  openGraph?: Record<string, string>;
  alternates?: { locale: string; url: string }[];
}
export interface Redirect extends Entity {
  sourcePath: string;
  targetPath: string;
  httpStatus: 301 | 302 | 303 | 307 | 308;
  source: Basis;
}
export interface Seo extends DomainHead {
  metadata: SeoMetadata[];
  redirects: Redirect[];
  canonicalUrls: (Entity & { targetId: string; url: string })[];
  structuredData: (Entity & { targetId: string; types: string[]; data: unknown })[];
}

export interface Extension {
  version: string;
  availability: Availability;
  schemaRef?: string;
  requiredCapabilities?: string[];
  dependencies?: string[];
  compatibility?: string;
  data?: Record<string, unknown>;
}

export interface Source {
  id: string;
  kind: string;
  uri: string;
}
export interface Evidence {
  id: string;
  evidenceType:
    | "source_api"
    | "source_database"
    | "source_filesystem"
    | "http_response"
    | "dom_observation"
    | "browser_observation"
    | "asset_analysis"
    | "human_input"
    | "agent_inference";
  sourceRef: string;
  capturedAt: string;
  method: string;
  description: string;
  contentHash?: string;
  complete?: boolean;
}
export interface Interpretation {
  id: string;
  entityRef: string;
  interpretationType: string;
  result: string;
  confidence: number;
  evidenceRefs: string[];
  reviewStatus: "pending" | "approved" | "rejected" | "corrected";
  producedBy: string;
}
export const DOMAINS = [
  "structure",
  "content",
  "presentation",
  "assets",
  "behavior",
  "identity",
  "integrations",
  "seo",
] as const;
export type DomainName = (typeof DOMAINS)[number];
export interface Loss {
  id: string;
  sourceRef: string;
  targetRef: string | null;
  category: DomainName | "site" | "extensions";
  status:
    | "partially_mapped"
    | "unmapped"
    | "unsupported"
    | "excluded_by_policy"
    | "requires_human_review";
  reason: string;
  impact: "low" | "medium" | "high";
  evidenceRefs?: string[];
}
export interface Provenance {
  sources: Source[];
  evidence: Evidence[];
  interpretations: Interpretation[];
  losses: Loss[];
  transformationHistory: { id: string; at: string; actor: string; action: string }[];
}

export interface CanonicalWebsiteIR {
  manifest: Manifest;
  site: Site;
  structure: Structure;
  content: Content;
  presentation: Presentation;
  assets: Assets;
  behavior: Behavior;
  identity: Identity;
  integrations: Integrations;
  seo: Seo;
  extensions: Record<string, Extension>;
  provenance: Provenance;
}

/** The collections of each domain, in document order. */
export const COLLECTIONS: { readonly [K in DomainName]: readonly string[] } = {
  structure: ["pages", "routes", "navigation", "templates"],
  content: ["types", "entries", "taxonomies", "relationships"],
  presentation: ["designTokens", "components", "layouts", "responsiveRules"],
  assets: ["media", "documents", "assetRelationships"],
  behavior: ["interactions", "forms", "workflows", "businessRules"],
  identity: ["userProfiles", "roles", "permissionModels"],
  integrations: ["services", "apis", "webhooks", "dependencies"],
  seo: ["metadata", "redirects", "canonicalUrls", "structuredData"],
};
export const IR_VERSION = "1.0.0";
export const SCHEMA_VERSION = "1.0.0";
