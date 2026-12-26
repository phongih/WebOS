# WebOS B0 – Canonical Website IR v1 Specification

**Document ID:** WEBOS-B0-SPEC-001  
**Version:** 1.0.0  
**Status:** Proposed – Architecture Review Required  
**Workstream:** B0 – Technical Architecture Foundation  
**Priority:** P0 – Foundational  
**Date:** 26 December 2026

---

# 1. Executive Summary

## 1.1 Purpose

Canonical Website IR (Intermediate Representation) is the platform-independent semantic representation of a website within WebOS.

It provides a common data model through which WebOS can:

1. Discover and understand an existing website.
2. Represent its structure, content, presentation, functionality and dependencies.
3. Preserve the relationship between source data and interpreted meaning.
4. Evaluate possible target architectures.
5. Generate transformation plans.
6. Execute controlled migration and reconstruction.
7. Validate the transformed website against the source.
8. Maintain traceability throughout the transformation lifecycle.

The Canonical Website IR is the central contract between source adapters, WebOS intelligence services, transformation engines and target adapters.

## 1.2 Architectural principle

**Source platforms are different. Website semantics are shared.**

WordPress, Drupal, Joomla, Wix and custom-built websites expose different technical structures. WebOS must not allow those source-specific structures to become the permanent foundation of its transformation engine.

Instead:

```text
Source Website
      |
      v
Source Adapter
      |
      v
Canonical Website IR
      |
      v
Website Intelligence
      |
      v
Architecture & Migration Planning
      |
      v
Transformation Engine
      |
      v
Target Adapter
      |
      v
Transformed Website
      |
      v
Validation & Acceptance
```

The IR must preserve semantic meaning without requiring the source and target platforms to share the same implementation model.

## 1.3 Non-goals

Canonical Website IR v1 is not:

- A universal database schema for every CMS.
- A direct copy of WordPress, Drupal or Joomla database structures.
- A page-builder document format.
- A frontend component library.
- A target-framework-specific rendering model.
- A guarantee that every website feature can be automatically reconstructed.
- A replacement for source-specific extraction evidence.
- An instruction for agents to modify production websites directly.

WebOS must distinguish between what was observed, what was inferred and what remains unknown.

---

# 2. Design Principles

| Principle | Requirement |
|---|---|
| Platform independence | No source CMS-specific assumptions in the canonical core |
| Semantic-first | Represent meaning and relationships, not only HTML or database records |
| Loss awareness | Record unsupported, missing and unmapped information |
| Provenance | Every important interpreted entity must be traceable to its source |
| Evidence-based | Inferences must have evidence and confidence metadata |
| Deterministic | Identical validated inputs should produce equivalent canonical outputs |
| Versioned | Schema and document versions must be explicit |
| Extensible | New business domains must not require redesigning the core |
| Reversible | Preserve enough source mapping to support reconciliation and rollback planning |
| Secure by design | Avoid unnecessary collection of credentials and personal information |
| Human governed | Critical interpretations and migration decisions require approval |

## 2.1 Separation of concerns

WebOS must maintain four distinct layers:

1. **Source Evidence:** What the source adapter actually observed.
2. **Canonical Semantics:** What the observed data represents in a platform-independent model.
3. **Architecture Decisions:** How the website should be reconstructed.
4. **Target Implementation:** How the chosen architecture is implemented.

These layers must not be collapsed into a single representation.

For example, an HTML navigation menu is source evidence. A hierarchical navigation structure is canonical semantics. A Next.js navigation component is a target implementation.

---

# 3. Canonical Website IR Architecture

## 3.1 Canonical document structure

The top-level document is named `CanonicalWebsiteIR`.

```text
CanonicalWebsiteIR
│
├── manifest
│   ├── irVersion
│   ├── schemaVersion
│   ├── snapshotId
│   ├── projectId
│   ├── sourcePlatform
│   ├── generatedAt
│   └── extractionProfile
│
├── site
│   ├── identity
│   ├── domains
│   ├── locales
│   └── settings
│
├── structure
│   ├── pages
│   ├── routes
│   ├── navigation
│   └── templates
│
├── content
│   ├── types
│   ├── entries
│   ├── taxonomies
│   └── relationships
│
├── presentation
│   ├── designTokens
│   ├── components
│   ├── layouts
│   └── responsiveRules
│
├── assets
│   ├── media
│   ├── documents
│   └── assetRelationships
│
├── behavior
│   ├── interactions
│   ├── forms
│   ├── workflows
│   └── businessRules
│
├── identity
│   ├── userProfiles
│   ├── roles
│   └── permissionModels
│
├── integrations
│   ├── services
│   ├── apis
│   ├── webhooks
│   └── dependencies
│
├── seo
│   ├── metadata
│   ├── redirects
│   ├── canonicalUrls
│   └── structuredData
│
├── extensions
│   └── namespaced domain extensions
│
└── provenance
    ├── sources
    ├── evidence
    ├── interpretations
    └── transformationHistory
```

## 3.2 Domain availability states

Not every website exposes every domain. WebOS must not interpret missing data as proof that a capability does not exist.

Every optional domain or significant feature must support the following states:

| State | Meaning |
|---|---|
| `present` | The capability or information was observed |
| `absent` | Evidence indicates that it does not exist |
| `unknown` | Insufficient evidence to determine its existence |
| `not_applicable` | The domain does not apply to this website |
| `unsupported` | The source adapter cannot extract or represent it |

Examples:

- A public website with no visible login page does not prove that no private user system exists.
- A crawler unable to access a form's backend must not mark its workflow as absent.
- An unsupported proprietary page-builder widget must be recorded as unsupported, not silently discarded.

---

# 4. Manifest Domain

## 4.1 Purpose

The manifest identifies the IR document, its source, its extraction context and its schema compatibility.

## 4.2 Required fields

| Field | Type | Required |
|---|---|---|
| `irVersion` | string | Yes |
| `schemaVersion` | string | Yes |
| `snapshotId` | UUID | Yes |
| `projectId` | UUID | Yes |
| `sourcePlatform` | object | Yes |
| `generatedAt` | ISO 8601 datetime | Yes |
| `extractionProfile` | string | Yes |
| `documentStatus` | string | Yes |

Example:

```json
{
  "manifest": {
    "irVersion": "1.0.0",
    "schemaVersion": "1.0.0",
    "snapshotId": "b7b90f30-5b65-4a22-89e0-9d4b57d1a001",
    "projectId": "8f6f4f75-6d2c-4db8-b48a-98f93e9e0001",
    "sourcePlatform": {
      "type": "wordpress",
      "version": "6.x",
      "detectionMethod": "source_adapter"
    },
    "generatedAt": "2026-12-26T08:00:00Z",
    "extractionProfile": "wordpress-full",
    "documentStatus": "partial"
  }
}
```

The example is illustrative. Actual identifiers and detected platform versions must come from the extraction process.

---

# 5. Site Domain

## 5.1 Purpose

Represents the identity and global configuration of the website.

## 5.2 Site model

```json
{
  "site": {
    "identity": {
      "name": "Example Website",
      "description": "Example description",
      "primaryLocale": "en",
      "supportedLocales": ["en", "vi"]
    },
    "domains": [
      {
        "hostname": "example.com",
        "protocol": "https",
        "isPrimary": true
      }
    ],
    "locales": [
      {
        "code": "en",
        "label": "English",
        "isDefault": true
      },
      {
        "code": "vi",
        "label": "Vietnamese",
        "isDefault": false
      }
    ],
    "settings": {
      "timezone": "Asia/Ho_Chi_Minh",
      "indexingEnabled": true
    }
  }
}
```

## 5.3 Requirements

- Support multiple domains and subdomains.
- Support multilingual and locale-specific content.
- Preserve language relationships between equivalent pages.
- Distinguish primary domains from aliases.
- Record detected settings separately from inferred settings.
- Never assume that a website has only one locale or domain.

---

# 6. Structure Domain

## 6.1 Purpose

Represents the information architecture and navigational structure of a website.

It must distinguish:

- Pages as semantic website entities.
- Routes as URL resolution rules.
- Navigation as user-facing navigational relationships.
- Templates as reusable structural presentation definitions.

These concepts are related but are not interchangeable.

## 6.2 Page model

```json
{
  "id": "page:home",
  "sourceRefs": ["source:wp:page:1"],
  "title": "Home",
  "slug": "home",
  "locale": "en",
  "pageType": "standard",
  "parentId": null,
  "templateRef": "template:homepage",
  "contentRefs": ["content:home"],
  "status": "published",
  "availability": "present"
}
```

`pageType` should be an extensible semantic classification, not a fixed list tied to a particular CMS.

## 6.3 Route model

```json
{
  "id": "route:home",
  "path": "/",
  "locale": "en",
  "targetType": "page",
  "targetId": "page:home",
  "httpStatus": 200,
  "isCanonical": true
}
```

Requirements:

- Support static and parameterized routes.
- Support locale prefixes.
- Preserve route-to-entity relationships.
- Preserve redirects and historical URL mappings.
- Detect conflicting route patterns.
- Distinguish an observed URL from an inferred target route.

## 6.4 Navigation model

```json
{
  "id": "navigation:main",
  "name": "Main Navigation",
  "items": [
    {
      "id": "navigation-item:home",
      "label": "Home",
      "targetType": "route",
      "targetId": "route:home",
      "children": []
    }
  ]
}
```

Navigation must support:

- Nested menu structures.
- Internal and external links.
- Labels independent of destination titles.
- Locale-specific variants.
- Visibility conditions where observed.
- Ordering and hierarchy.

## 6.5 Template model

A template is a reusable page structure, not necessarily a source theme file.

```json
{
  "id": "template:article",
  "name": "Article Template",
  "templateType": "content_detail",
  "regions": [
    {
      "id": "region:header",
      "role": "header"
    },
    {
      "id": "region:main",
      "role": "main"
    },
    {
      "id": "region:footer",
      "role": "footer"
    }
  ]
}
```

The IR must preserve source template identifiers through provenance rather than making them canonical identifiers.

---

# 7. Content Domain

## 7.1 Purpose

Represents structured content independently of the CMS content storage model.

## 7.2 Content types

Examples:

- Article
- News
- Product
- Event
- Service
- Landing Page
- Staff Profile
- Knowledge Article

Content types must be definable by the source adapter and extensible without changing the canonical core.

## 7.3 Content entry model

```json
{
  "id": "content:article:001",
  "typeRef": "content-type:article",
  "locale": "en",
  "title": "Example Article",
  "slug": "example-article",
  "status": "published",
  "fields": {
    "summary": {
      "type": "text",
      "value": "Example summary"
    },
    "body": {
      "type": "rich_text",
      "value": {
        "format": "html",
        "content": "<p>Example content</p>"
      }
    },
    "publishedAt": {
      "type": "datetime",
      "value": "2026-12-01T08:00:00Z"
    }
  },
  "taxonomyRefs": [],
  "relationshipRefs": [],
  "assetRefs": []
}
```

## 7.4 Field types

The canonical field system should support at least:

- `text`
- `long_text`
- `rich_text`
- `number`
- `boolean`
- `date`
- `datetime`
- `url`
- `email`
- `phone`
- `image_ref`
- `asset_ref`
- `reference`
- `reference_list`
- `json`
- `unknown`

The canonical type system must not assume that every source field can be mapped losslessly.

For unsupported field types, preserve the original source representation through a namespaced source extension and record the mapping limitation.

## 7.5 Taxonomies

Represent categories, tags, classifications and hierarchical terms.

```json
{
  "id": "taxonomy:category:technology",
  "taxonomyType": "category",
  "name": "Technology",
  "slug": "technology",
  "parentId": null,
  "locale": "en"
}
```

## 7.6 Content relationships

Relationships must be explicit, typed and independently identifiable.

Examples:

- Article → Author
- Product → Category
- Event → Venue
- Page → Related Article
- Staff Profile → Department

Avoid embedding all relationships inside arbitrary JSON fields. Explicit relationships improve validation, transformation and reconciliation.

---

# 8. Presentation Domain

## 8.1 Purpose

Represents the visual and compositional semantics of the source website.

Presentation must not be coupled to React, Vue, Next.js, WordPress themes or any other target technology.

## 8.2 Design tokens

Represent observed or inferred design variables:

- Colors
- Typography
- Spacing
- Borders
- Radius
- Shadows
- Breakpoints
- Container widths

Example:

```json
{
  "designTokens": {
    "colors": {
      "primary": {
        "value": "#1A4B8C",
        "source": "observed"
      }
    },
    "typography": {
      "bodyFont": {
        "value": "Arial",
        "source": "observed"
      }
    }
  }
}
```

## 8.3 Component model

A canonical component represents a semantic or visual unit, not a framework-specific component.

Examples:

- Header
- Hero
- Navigation
- Card
- Article List
- Image Gallery
- Footer
- Call to Action
- Search Interface

```json
{
  "id": "component:hero:home",
  "componentType": "hero",
  "name": "Homepage Hero",
  "properties": {
    "heading": "Welcome",
    "alignment": "center"
  },
  "assetRefs": [],
  "childRefs": []
}
```

## 8.4 Layout model

Layouts describe the composition and hierarchy of components.

They must support:

- Component nesting.
- Region ordering.
- Responsive variants.
- Visibility rules.
- Reusable component references.
- Source-specific layout evidence.

The canonical model should not simply serialize a source page builder's internal JSON and call that a universal representation.

## 8.5 Responsive rules

Where possible, preserve observed breakpoint behavior, responsive variants and layout transitions.

If responsive behavior cannot be established from the available evidence, record it as `unknown`.

---

# 9. Assets Domain

## 9.1 Purpose

Represents media and downloadable resources independently of their source storage location.

Supported categories:

- Images
- Videos
- Audio
- Documents
- Fonts
- Icons
- Other binary assets

## 9.2 Asset model

```json
{
  "id": "asset:image:001",
  "assetType": "image",
  "filename": "hero.jpg",
  "mimeType": "image/jpeg",
  "sizeBytes": 245000,
  "dimensions": {
    "width": 1920,
    "height": 1080
  },
  "sourceLocation": {
    "uri": "https://example.com/uploads/hero.jpg"
  },
  "checksum": {
    "algorithm": "sha256",
    "value": "example-checksum"
  },
  "metadata": {
    "altText": "Example hero image"
  }
}
```

## 9.3 Requirements

- Preserve asset references and content relationships.
- Support duplicate detection through checksums.
- Preserve alt text and relevant accessibility metadata.
- Distinguish source URL from the asset's future target storage location.
- Record unavailable, restricted or failed asset extraction.
- Avoid treating a remote URL as proof that the asset has been successfully acquired.

---

# 10. Behavior Domain

## 10.1 Purpose

Represents interactive and functional website behavior.

A website transformation cannot be considered complete merely because its pages look similar.

## 10.2 Supported entities

- Interactions
- Forms
- Workflows
- Business rules
- Events and triggers
- External action references

## 10.3 Form model

```json
{
  "id": "form:contact",
  "name": "Contact Form",
  "fields": [
    {
      "id": "field:name",
      "name": "name",
      "fieldType": "text",
      "required": true
    },
    {
      "id": "field:email",
      "name": "email",
      "fieldType": "email",
      "required": true
    }
  ],
  "submission": {
    "method": "unknown",
    "destination": null
  },
  "availability": "partial"
}
```

A public crawler may identify form fields and visible validation behavior. It generally cannot establish the backend submission destination or business workflow without additional access.

## 10.4 Workflow model

A workflow may contain:

- Trigger
- Conditions
- Actions
- External services
- State transitions
- Error handling

Do not infer backend business rules from frontend appearance alone.

## 10.5 Functional reconstruction status

Every behavior requiring reconstruction should have a status such as:

- `fully_observed`
- `partially_observed`
- `inferred`
- `not_observed`
- `unsupported`

The migration engine must not claim functional parity when only the visual interface has been reconstructed.

---

# 11. Identity Domain

## 11.1 Purpose

Represents website identity and authorization concepts when they are within the authorized extraction scope.

Supported concepts:

- User profiles
- Roles
- Permission models
- Membership relationships
- Authentication configuration references

## 11.2 Security constraints

WebOS must not automatically migrate:

- Password hashes.
- Authentication secrets.
- API credentials.
- Session tokens.
- Private keys.
- Sensitive personal information without explicit authorization and a documented purpose.

Identity migration requires a separate security and data migration decision.

The IR may represent the existence of an authentication system without collecting its credentials or private user records.

---

# 12. Integrations Domain

## 12.1 Purpose

Represents dependencies between the website and external systems.

Examples:

- CRM
- Payment gateways
- Analytics
- Marketing automation
- Search services
- Maps
- Email providers
- Social authentication
- External APIs
- Webhooks

## 12.2 Integration model

```json
{
  "id": "integration:analytics",
  "integrationType": "analytics",
  "provider": "unknown",
  "purpose": "website_analytics",
  "connection": {
    "type": "client_side_script",
    "credentialStatus": "not_collected"
  },
  "availability": "partial",
  "evidenceRefs": []
}
```

Requirements:

- Record detected dependencies.
- Identify integration purpose where evidence supports it.
- Distinguish provider identification from provider inference.
- Never store secrets in the IR.
- Preserve API and webhook dependency references without assuming that they can be recreated automatically.

---

# 13. SEO Domain

## 13.1 Purpose

Represents search engine optimization and URL continuity information.

Supported concepts:

- Page titles
- Meta descriptions
- Canonical URLs
- Robots directives
- Open Graph metadata
- Structured data
- XML sitemap references
- Redirects
- Language alternates
- Indexing status

## 13.2 Redirect model

```json
{
  "id": "redirect:001",
  "sourcePath": "/old-page",
  "targetPath": "/new-page",
  "httpStatus": 301,
  "source": "observed"
}
```

SEO preservation is a first-class migration requirement.

A transformed website must not silently discard historical routes, canonical relationships or redirect rules.

---

# 14. Extension Architecture

## 14.1 Purpose

The canonical core must remain stable while supporting specialized website domains.

## 14.2 Extension namespaces

Proposed namespaces:

| Namespace | Domain |
|---|---|
| `webos.commerce` | Products, carts, orders, payments |
| `webos.membership` | Membership and subscriptions |
| `webos.learning` | Courses, lessons, assessments |
| `webos.booking` | Reservations and appointments |
| `webos.community` | Forums and user-generated content |
| `webos.marketing` | Campaigns, leads, tracking |
| `webos.enterprise` | Complex business workflows |

Extensions must include:

- Namespace.
- Extension version.
- Schema reference.
- Required capabilities.
- Dependency declarations.
- Compatibility rules.

## 14.3 Extension example

```json
{
  "extensions": {
    "webos.commerce": {
      "version": "1.0.0",
      "availability": "present",
      "data": {
        "catalogRef": "commerce:catalog:001"
      }
    }
  }
}
```

An extension must not redefine or contradict a canonical core entity.

---

# 15. Provenance and Evidence Model

## 15.1 Purpose

Provenance is a foundational capability, not optional metadata.

WebOS must be able to explain:

- Where a piece of information came from.
- How it was extracted.
- Whether it was directly observed or inferred.
- Which adapter produced it.
- Which evidence supports it.
- Whether the evidence is complete or partial.

## 15.2 Evidence categories

| Category | Description |
|---|---|
| `source_api` | Retrieved through an authorized source API |
| `source_database` | Retrieved from an authorized database |
| `source_filesystem` | Retrieved from an authorized file system |
| `http_response` | Retrieved from HTTP responses |
| `dom_observation` | Observed in rendered DOM |
| `browser_observation` | Observed through browser interaction |
| `asset_analysis` | Derived from an asset |
| `human_input` | Supplied or confirmed by a human |
| `agent_inference` | Inferred by a WebOS agent |

## 15.3 Evidence model

```json
{
  "id": "evidence:001",
  "evidenceType": "dom_observation",
  "sourceRef": "source:page:home",
  "capturedAt": "2026-12-26T08:00:00Z",
  "method": "browser_inspection",
  "description": "Observed homepage hero heading",
  "contentHash": "example-hash"
}
```

## 15.4 Interpretation model

```json
{
  "id": "interpretation:001",
  "entityRef": "component:hero:home",
  "interpretationType": "component_classification",
  "result": "hero",
  "confidence": 0.96,
  "evidenceRefs": [
    "evidence:001"
  ],
  "reviewStatus": "pending"
}
```

Confidence is a measure of inference certainty, not proof of correctness.

An agent must not convert a low-confidence interpretation into an established fact merely by writing it into the canonical document.

## 15.5 Provenance requirements

- Canonical entities should carry source references where applicable.
- Inferences must link to evidence.
- Human corrections must be traceable.
- Extraction timestamps must be retained.
- Evidence must be immutable within a snapshot.
- Changes between snapshots must be identifiable.
- Sensitive evidence must follow access-control and retention policies.

---

# 16. Identifier and Relationship Strategy

## 16.1 Canonical IDs

Canonical entities must have stable identifiers independent of source platform identifiers.

Examples:

```text
site:main
page:home
route:home
content:article:001
asset:image:001
component:hero:home
integration:analytics
```

Production implementations should use collision-resistant identifiers, such as UUIDs or UUIDv7, with readable prefixes where useful.

## 16.2 Source references

Source identifiers must be preserved separately.

Example:

```json
{
  "id": "content:article:001",
  "sourceRefs": [
    {
      "adapter": "wordpress",
      "entityType": "post",
      "sourceId": "123"
    }
  ]
}
```

The source identifier is a mapping reference, not the canonical identity.

## 16.3 Relationship integrity

Every reference must be validated against an existing entity or an explicitly declared external reference.

The IR validator must detect:

- Broken references.
- Duplicate canonical IDs.
- Invalid parent-child relationships.
- Circular structures where not permitted.
- Missing required relationships.
- Cross-locale inconsistencies.

---

# 17. Data Completeness and Loss Accounting

## 17.1 Requirement

Every extraction and transformation must account for information that was not captured, not understood or not mapped.

## 17.2 Mapping status

Recommended mapping states:

- `mapped`
- `partially_mapped`
- `unmapped`
- `unsupported`
- `excluded_by_policy`
- `requires_human_review`

## 17.3 Loss record

```json
{
  "id": "loss:001",
  "sourceRef": "source:custom-widget:001",
  "targetRef": null,
  "category": "presentation",
  "status": "requires_human_review",
  "reason": "Source widget behavior could not be reconstructed",
  "impact": "high"
}
```

## 17.4 No silent data loss

The transformation engine must never silently omit an entity, relationship, behavior or asset that was present in the source IR.

Every exclusion must have a reason and a traceable record.

---

# 18. Versioning and Compatibility

## 18.1 Version model

Use semantic versioning:

`MAJOR.MINOR.PATCH`

| Version change | Meaning |
|---|---|
| MAJOR | Breaking changes to the canonical contract |
| MINOR | Backward-compatible additions |
| PATCH | Clarifications and non-breaking corrections |

## 18.2 Version separation

WebOS must distinguish:

- IR document version.
- JSON Schema version.
- Source adapter version.
- Target adapter version.
- Extension version.

These versions must not be treated as interchangeable.

## 18.3 Compatibility policy

- A document must declare its schema version.
- Validators must reject unsupported major versions.
- New optional fields should not break older consumers.
- Deprecated fields require a migration policy.
- Source-specific extensions must remain namespaced.
- Schema migrations must be testable and traceable.

---

# 19. Source Adapter Contract

## 19.1 Responsibility

A source adapter extracts website information and translates it into Canonical Website IR.

It must not decide the target architecture or independently execute the migration.

## 19.2 Standard adapter interface

Conceptual interface:

```typescript
interface SourceAdapter {
  identify(input: SourceInput): Promise<SourceDetectionResult>;

  inspect(
    input: SourceInput,
    options: ExtractionOptions
  ): Promise<SourceInspectionResult>;

  extract(
    inspection: SourceInspectionResult
  ): Promise<CanonicalWebsiteIR>;

  validate(
    ir: CanonicalWebsiteIR
  ): Promise<IRValidationResult>;
}
```

This is a conceptual contract. Exact TypeScript types and runtime interfaces will be finalized during adapter technical design.

## 19.3 Initial adapters

| Adapter | Role |
|---|---|
| WordPress | Reference source adapter |
| Generic Crawler | Public website structural discovery |
| Drupal | Future source adapter |
| Joomla | Future source adapter |
| Wix | Future source adapter |
| Squarespace | Future source adapter |
| Legacy/Custom | Future source adapter |

## 19.4 Extraction profiles

Adapters should declare extraction profiles:

- `public_crawl`
- `authenticated_browser`
- `source_api`
- `database_full`
- `filesystem_full`
- `hybrid_full`

The adapter must declare what each profile can and cannot discover.

A public crawler must not claim the completeness of an authenticated database extraction.

---

# 20. Target Adapter Contract

## 20.1 Responsibility

A target adapter consumes the canonical IR and implements the website using an approved target architecture.

It must not redefine the canonical meaning of the source website.

## 20.2 Conceptual interface

```typescript
interface TargetAdapter {
  assessCompatibility(
    ir: CanonicalWebsiteIR,
    targetProfile: TargetArchitectureProfile
  ): Promise<TargetCompatibilityResult>;

  generatePlan(
    ir: CanonicalWebsiteIR,
    approvedContract: MigrationContract
  ): Promise<TargetBuildPlan>;

  build(
    plan: TargetBuildPlan
  ): Promise<TargetBuildResult>;

  validate(
    result: TargetBuildResult
  ): Promise<TargetValidationResult>;
}
```

Target adapters are implementation-specific, while the IR remains target-independent.

---

# 21. Validation Framework

## 21.1 Validation layers

The IR must pass several validation layers before it can be used by the transformation engine.

| Layer | Validation |
|---|---|
| Schema | JSON Schema compliance |
| Structural | Entity and relationship integrity |
| Semantic | Required meaning and type consistency |
| Provenance | Evidence and source traceability |
| Completeness | Missing and unsupported data accounting |
| Security | Sensitive data and credential policy |
| Compatibility | Version and extension compatibility |

## 21.2 Validation severity

- `error`: IR is invalid and must not proceed.
- `warning`: IR is usable only with documented limitations.
- `info`: Non-blocking observation.

## 21.3 Snapshot acceptance

An IR snapshot should not be accepted solely because its JSON is syntactically valid.

It must also satisfy the applicable domain, provenance, relationship and loss-accounting checks.

---

# 22. Security and Privacy Requirements

The IR is a potentially sensitive representation of a business website.

Minimum requirements:

1. Tenant isolation at storage and retrieval layers.
2. Access control by project and role.
3. Encryption in transit and at rest.
4. No credentials or secrets in canonical fields.
5. Explicit authorization for authenticated extraction.
6. PII minimization.
7. Evidence retention and deletion policies.
8. SSRF protection for crawlers and URL extractors.
9. Isolated browser execution.
10. Audit logs for extraction, interpretation and transformation access.

Source HTML, page text, documents and embedded metadata must be treated as untrusted data.

Instructions found inside a source website must never override WebOS system policies or agent permissions.

---

# 23. Canonical Website IR JSON Schema

The implementation should use JSON Schema Draft 2020-12.

The first schema release should be modular rather than one large manually maintained schema file.

Proposed schema structure:

```text
schemas/
└── canonical-website-ir/
    └── 1.0.0/
        ├── root.schema.json
        ├── manifest.schema.json
        ├── site.schema.json
        ├── structure.schema.json
        ├── content.schema.json
        ├── presentation.schema.json
        ├── assets.schema.json
        ├── behavior.schema.json
        ├── identity.schema.json
        ├── integrations.schema.json
        ├── seo.schema.json
        ├── provenance.schema.json
        ├── extensions.schema.json
        └── common.schema.json
```

## 23.1 Root schema requirements

The root schema must:

- Require `manifest`.
- Require `site`.
- Require `provenance`.
- Define the allowed canonical domains.
- Support explicit availability states.
- Support versioned extensions.
- Reject invalid core structures.
- Permit explicitly namespaced extension data.

The schema should use `$defs` and `$ref` to avoid duplicated definitions.

## 23.2 Strictness policy

Use strict validation for canonical core fields.

Do not use unrestricted `additionalProperties: true` throughout the core schema.

Extension points must be explicit, documented and namespaced.

Source-specific raw data belongs in provenance or source extensions, not arbitrary unvalidated core properties.

---

# 24. Test Fixtures and Conformance Suite

## 24.1 Purpose

A canonical schema is not proven by a successful schema compilation alone.

It must be tested against websites with materially different structures.

## 24.2 Initial fixtures

| Fixture | Characteristics |
|---|---|
| Fixture A | Simple corporate website |
| Fixture B | Multilingual content website |
| Fixture C | Hierarchical navigation and complex templates |
| Fixture D | Website with forms and integrations |
| Fixture E | Commerce website |
| Fixture F | Legacy/custom website with incomplete discovery |

## 24.3 Required test categories

- Schema validation.
- Multilingual page mapping.
- Hierarchical navigation.
- Dynamic and static routes.
- Content type mapping.
- Taxonomy and relationships.
- Asset references.
- Design-token extraction.
- Component hierarchy.
- Form and behavior representation.
- Integration detection.
- Provenance validation.
- Unsupported feature recording.
- Version compatibility.
- Loss accounting.
- Tenant and sensitive-data boundaries.

## 24.4 Cross-adapter conformance

At least two materially different source extraction approaches must be used to validate the canonical model.

The first implementation should use:

1. WordPress source adapter.
2. Generic public crawler.

Where both approaches inspect the same website, their outputs should be semantically comparable for overlapping observable information.

A later CMS adapter, such as Drupal or Joomla, should be used to challenge the assumption that the IR is truly platform-independent.

---

# 25. B0 Acceptance Criteria

B0 cannot be considered complete until the following conditions are met.

| ID | Acceptance criterion | Priority |
|---|---|---|
| IR-001 | Canonical root document and manifest defined | P0 |
| IR-002 | Core domain model documented | P0 |
| IR-003 | Platform-independent semantic model established | P0 |
| IR-004 | Page, route, navigation and template models validated | P0 |
| IR-005 | Content, taxonomy and relationship models validated | P0 |
| IR-006 | Presentation and asset models validated | P0 |
| IR-007 | Behavior and integration models defined | P0 |
| IR-008 | Provenance and evidence model implemented in specification | P0 |
| IR-009 | Unknown and unsupported states supported | P0 |
| IR-010 | Loss-accounting mechanism defined | P0 |
| IR-011 | Versioning and extension rules documented | P0 |
| IR-012 | JSON Schema Draft 2020-12 validates fixtures | P0 |
| IR-013 | WordPress reference fixture mapped to IR | P0 |
| IR-014 | Generic crawler fixture mapped to IR | P0 |
| IR-015 | Equivalent observable semantics can be compared across adapters | P0 |
| IR-016 | Sensitive data and credentials excluded by default | P0 |
| IR-017 | Target-framework independence demonstrated | P0 |

Acceptance requires evidence, not merely documentation that a feature is planned.

---

# 26. B0 Implementation Sequence

The following sequence is proposed for architecture approval.

| Phase | Deliverable | Exit condition |
|---|---|---|
| B0.1 | IR Domain Discovery | Domain boundaries and terminology agreed |
| B0.2 | IR Schema Design | Canonical entity and relationship definitions reviewed |
| B0.3 | Provenance & Versioning | Evidence, loss and compatibility contracts approved |
| B0.4 | WordPress Reference Adapter | Representative source data mapped to IR |
| B0.5 | Contract Integration | Schema, adapter and validation tests pass |
| B0.6 | Architecture Acceptance | B0 acceptance evidence reviewed and approved |

No production transformation should be authorized merely by completion of the IR specification.

---

# 27. Proposed ADR Foundation

| ADR | Title | Priority |
|---|---|---|
| ADR-001 | Canonical Website IR | P0 |
| ADR-002 | IR Versioning and Compatibility | P0 |
| ADR-003 | Provenance and Evidence Model | P0 |
| ADR-004 | Domain Extension Architecture | P0 |
| ADR-005 | Source Adapter Contract | P1 |
| ADR-006 | Target Adapter Contract | P1 |
| ADR-007 | Migration Contract Engine | P1 |
| ADR-008 | Agent Orchestration and Governance | P1 |

ADR-001 through ADR-004 should be reviewed before adapter implementation becomes a committed architectural dependency.

---

# 28. Architectural Risks and Open Decisions

| Risk | Potential impact | Required response |
|---|---|---|
| IR becomes too CMS-specific | Every new adapter requires schema changes | Enforce semantic core and source extensions |
| IR becomes excessively generic | Transformation engine cannot act reliably | Define concrete entities and typed relationships |
| Public crawling is mistaken for full extraction | Hidden functionality is lost | Declare extraction profiles and completeness |
| AI inference is treated as fact | Incorrect reconstruction | Preserve evidence and confidence |
| Page structure and content are conflated | Poor target architecture | Maintain separate domains and references |
| Extensions become uncontrolled | Schema fragmentation | Namespace, version and validate extensions |
| Secrets enter IR | Security exposure | Sensitive-data filtering and validation |
| Unsupported behavior is silently omitted | Functional regression | Mandatory loss accounting |

## Open decisions before implementation

1. Whether canonical entity identifiers will be UUIDv7 or another collision-resistant strategy.
2. Whether large binary assets are stored outside IR documents with immutable object references.
3. Whether provenance evidence is embedded, externally referenced or hybrid.
4. Whether snapshot-level diffs are generated during extraction or by a separate comparison service.
5. Whether the first implementation uses a JSON Schema validator only or also introduces a semantic validation engine.

These decisions should be recorded in the relevant ADRs rather than hidden inside implementation details.

---

# 29. Final Architectural Position

Canonical Website IR is the foundational contract of WebOS.

It must be designed around website semantics rather than the technical structure of any one CMS.

The architecture must preserve the distinction between:

- What the source contains.
- What WebOS can observe.
- What WebOS believes the source means.
- What WebOS proposes to build.
- What has actually been implemented.
- What has passed validation.

The canonical model is not merely a data transfer format. It is the shared semantic foundation for discovery, intelligence, architecture planning, transformation and validation.

**The governing sequence is:**

1. Establish the canonical model.
2. Validate it against materially different source platforms.
3. Establish adapter contracts.
4. Establish migration contracts.
5. Introduce governed agent orchestration.
6. Execute transformations only after approval.

**IR First. Architecture Second. Agents Third.**

**WebOS principle: AI interprets. Canonical IR preserves meaning. Contracts govern transformation. Evidence proves completion.**