import { describe, expect, it } from "vitest";
import {
  canonicalId,
  compareIR,
  contentHash,
  documentHash,
  DOMAINS,
  COLLECTIONS,
  findSecret,
  IRBuilder,
  normalizePath,
  redactSecrets,
  validateIR,
  type CanonicalWebsiteIR,
  type CoverageDefaults,
} from "../src/index.js";

const T = "2026-12-26T01:00:00.000Z";
const coverage = Object.fromEntries(
  DOMAINS.map((d) => [
    d,
    Object.fromEntries(
      COLLECTIONS[d].map((c) => [c, { availability: "unknown", reason: "not seen" }]),
    ),
  ]),
) as CoverageDefaults;
function sample(): CanonicalWebsiteIR {
  const b = new IRBuilder(
    {
      snapshotId: "b7b90f30-5b65-4a22-89e0-9d4b57d1a001",
      projectId: "8f6f4f75-6d2c-4db8-b48a-98f93e9e0001",
      sourcePlatform: { type: "x", version: null, detectionMethod: "t" },
      sourceAdapter: { name: "t", version: "0.1.0" },
      generatedAt: T,
      extractionProfile: "public_crawl",
      documentStatus: "partial",
    },
    {
      identity: { name: "S", primaryLocale: "vi", supportedLocales: ["vi", "en"] },
      domains: [{ hostname: "a.example", protocol: "https", isPrimary: true }],
      locales: [
        { code: "vi", isDefault: true },
        { code: "en", isDefault: false },
      ],
      settings: { observed: {}, inferred: {} },
    },
    "t@0.1.0",
  );
  const ev = [
    b.evidence({
      key: "/",
      evidenceType: "http_response",
      sourceRef: b.source("website", "https://a.example"),
      capturedAt: T,
      method: "http_get",
      description: "GET /",
      bytes: "x",
    }),
  ];
  for (const [id, path, locale] of [
    ["page:home", "/", "vi"],
    ["page:a", "/a", "vi"],
    ["page:en", "/en", "en"],
  ] as const) {
    b.ir.structure.pages.push({
      id,
      title: id,
      locale,
      pageType: "standard",
      parentId: id === "page:a" ? "page:home" : null,
      contentRefs: [],
      status: "published",
      evidenceRefs: ev,
    });
    b.ir.structure.routes.push({
      id: id.replace("page", "route"),
      path,
      locale,
      targetType: "page",
      targetId: id,
      httpStatus: 200,
      isCanonical: true,
      basis: "observed",
      evidenceRefs: ev,
    });
  }
  b.ir.structure.navigation.push({
    id: "navigation:main",
    name: "Main",
    evidenceRefs: ev,
    items: [
      {
        id: "navigation-item:a",
        label: "A",
        targetType: "route",
        targetId: "route:a",
        children: [],
      },
    ],
  });
  return b.finish(coverage);
}
type Mutate = (ir: CanonicalWebsiteIR) => void;
const codes = (m: Mutate) => {
  const ir = structuredClone(sample());
  m(ir);
  return validateIR(ir)
    .findings.filter((f) => f.severity === "error")
    .map((f) => `${f.layer}/${f.code}`);
};

it("a clean document passes every layer", () => {
  const r = validateIR(sample());
  expect(r.findings.filter((f) => f.severity !== "info")).toEqual([]);
  expect(new Set(Object.values(r.layers))).toEqual(new Set(["passed"]));
});

describe("each layer refuses what it is there for", () => {
  const cases: [string, Mutate, string][] = [
    [
      "no version",
      (i) => void delete (i.manifest as Partial<typeof i.manifest>).schemaVersion,
      "compatibility/no_version",
    ],
    [
      "another major version",
      (i) => void (i.manifest.schemaVersion = "2.0.0"),
      "compatibility/unsupported_major",
    ],
    [
      "missing extension dependency",
      (i) =>
        void (i.extensions["source.x"] = {
          version: "1.0.0",
          availability: "present",
          dependencies: ["webos.commerce"],
        }),
      "compatibility/missing_extension",
    ],
    [
      "an undocumented core field",
      (i) => void ((i.structure.pages[0] as unknown as Record<string, unknown>).wpId = 7),
      "schema/schema_additionalProperties",
    ],
    [
      "an extension outside its namespace",
      (i) => void (i.extensions["acme"] = { version: "1.0.0", availability: "present" }),
      "schema/schema_additionalProperties",
    ],
    [
      "availability `partial`",
      (i) => void (i.structure.pages[0]!.availability = "partial" as never),
      "schema/schema_enum",
    ],
    [
      "an interpretation without evidence",
      (i) =>
        void i.provenance.interpretations.push({
          id: "interpretation:x",
          entityRef: "page:a",
          interpretationType: "t",
          result: "r",
          confidence: 0.9,
          evidenceRefs: [],
          reviewStatus: "pending",
          producedBy: "t",
        }),
      "schema/schema_minItems",
    ],
    [
      "an asset called acquired without a checksum",
      (i) =>
        void i.assets.media.push({
          id: "asset:x",
          assetType: "image",
          filename: "x",
          sourceLocation: { uri: "https://a.example/x" },
          acquisition: { status: "acquired" },
          evidenceRefs: [],
        }),
      "schema/schema_required",
    ],
    [
      "a broken reference",
      (i) => void (i.structure.pages[0]!.parentId = "page:none"),
      "structural/broken_reference",
    ],
    [
      "a reference of the wrong kind",
      (i) => void (i.structure.pages[0]!.parentId = "route:home"),
      "structural/wrong_reference_kind",
    ],
    [
      "a duplicate id",
      (i) => void i.structure.pages.push(structuredClone(i.structure.pages[0]!)),
      "structural/duplicate_id",
    ],
    [
      "a page cycle",
      (i) => void (i.structure.pages.find((p) => p.id === "page:home")!.parentId = "page:a"),
      "structural/cycle",
    ],
    [
      "conflicting route patterns",
      (i) => {
        const r = i.structure.routes[0]!;
        i.structure.routes.push(
          { ...r, id: "route:p1", path: "/b/{x}" },
          { ...r, id: "route:p2", path: "/b/{y}" },
        );
      },
      "structural/route_conflict",
    ],
    [
      "a route and page in different languages",
      (i) => void (i.structure.routes.find((r) => r.id === "route:en")!.locale = "vi"),
      "semantic/cross_locale",
    ],
    [
      "a crawl claiming that something is absent",
      (i) =>
        void (i.identity.coverage.userProfiles = {
          availability: "absent",
          reason: "no login page",
        }),
      "semantic/unprovable_absence",
    ],
    [
      "a crawl claiming to be complete",
      (i) => void (i.manifest.documentStatus = "complete"),
      "semantic/false_completeness",
    ],
    [
      "an HTTP status nobody received",
      (i) => void (i.structure.routes[0]!.basis = "inferred"),
      "semantic/inferred_status",
    ],
    [
      "functional parity from the look of a form",
      (i) =>
        void i.behavior.forms.push({
          id: "form:x",
          name: "x",
          fields: [],
          submission: { method: "unknown", destination: null },
          observation: "fully_observed",
          evidenceRefs: [i.provenance.evidence[0]!.id],
        }),
      "semantic/false_parity",
    ],
    [
      "an entity from nowhere",
      (i) => void delete i.structure.pages[0]!.evidenceRefs,
      "provenance/no_provenance",
    ],
    [
      "an inference passed off as a fact",
      (i) => void (i.structure.pages[0]!.observation = "inferred"),
      "provenance/undeclared_inference",
    ],
    [
      "an adapter approving itself",
      (i) =>
        void i.provenance.interpretations.push({
          id: "interpretation:x",
          entityRef: "page:a",
          interpretationType: "t",
          result: "r",
          confidence: 0.9,
          evidenceRefs: [i.provenance.evidence[0]!.id],
          reviewStatus: "approved",
          producedBy: "t",
        }),
      "provenance/self_approved",
    ],
    [
      "an empty collection nobody explains",
      (i) => void delete i.behavior.coverage.workflows,
      "completeness/silent_gap",
    ],
    [
      "an unsupported thing without a loss record",
      (i) => void (i.structure.pages[0]!.availability = "unsupported"),
      "completeness/unrecorded_loss",
    ],
    [
      "a private key",
      (i) => void (i.site.identity.description = "-----BEGIN PRIVATE KEY-----"),
      "security/secret",
    ],
    [
      "a field called password",
      (i) =>
        void (i.extensions["source.x"] = {
          version: "1.0.0",
          availability: "present",
          data: { password: "hunter2" },
        }),
      "security/secret",
    ],
  ];
  it.each(cases)("%s", (_n, m, code) => expect(codes(m)).toContain(code));
  it("a finding never repeats the secret", () => {
    const ir = sample();
    ir.site.identity.description = "postgres://app:Hunter2xyz@db/x";
    expect(JSON.stringify(validateIR(ir))).not.toContain("Hunter2xyz");
  });
  it.each([null, 1, "x", [], {}, { manifest: null }])("garbage %j is refused, not thrown", (x) =>
    expect(validateIR(x).valid).toBe(false),
  );
  it("layers that could not run are skipped, not passed", () =>
    expect(validateIR({}).layers.structural).toBe("skipped"));
});

it("paths: one spelling per page", () => {
  for (const [a, b] of [
    ["/a/", "/a"],
    ["/a/index.html", "/a"],
    ["/", "/"],
    ["/a?utm_source=x&b=2&a=1#z", "/a?a=1&b=2"],
    ["/ti%E1%BA%BFng", "/tiếng"],
    ["//a", "/a"],
  ] as const)
    expect(normalizePath(`https://x.example${a}`)).toBe(normalizePath(`https://x.example${b}`));
  expect(normalizePath("https://x.example/%E0%A4%A")).toBe("/%E0%A4%A");
});
it("ids are stable and readable, whatever the script", () => {
  expect(canonicalId("page", "/giới-thiệu")).toMatch(/^page:gioi-thieu-[0-9a-f]{12}$/);
  expect(canonicalId("page", "/日本")).toMatch(/^page:[0-9a-f]{12}$/);
});
it("secrets are found and redacted; ordinary text is not", () => {
  const jwt = `eyJ${"a".repeat(12)}.eyJ${"b".repeat(12)}.${"c".repeat(12)}`;
  for (const s of [jwt, "https://u:pw@h/x", "?api_key=12345678", `$2y$10$${"a".repeat(53)}`]) {
    expect(findSecret(s)).not.toBeNull();
    expect(findSecret(redactSecrets(s).text)).toBeNull();
  }
  for (const s of [
    "https://a.example/x?page=2",
    "Mật khẩu của bạn",
    "a@b.example",
    "password=",
    "10:30 – 12:00",
  ])
    expect(findSecret(s)).toBeNull();
});

describe("snapshots compared", () => {
  it("identical, changed, added, removed and moved", () => {
    const a = sample();
    expect(compareIR(a, sample(), "snapshots").agreement).toBe(1);
    const b = structuredClone(a);
    b.structure.pages.find((p) => p.id === "page:a")!.title = "New";
    b.structure.pages.push({ ...b.structure.pages[0]!, id: "page:new" });
    b.structure.pages = b.structure.pages.filter((p) => p.id !== "page:en");
    const p = compareIR(a, b, "snapshots").kinds.find((k) => k.kind === "page")!;
    expect(p).toMatchObject({
      matched: 2,
      agreeing: 1,
      onlyLeft: ["page:en"],
      onlyRight: ["page:new"],
    });
    const ref = [{ adapter: "x", entityType: "post", sourceId: "5" }];
    const [c, d] = [structuredClone(a), structuredClone(a)];
    c.structure.pages[0]!.sourceRefs = ref;
    d.structure.pages[0]!.sourceRefs = ref;
    d.structure.pages[0]!.id = "page:moved";
    expect(compareIR(c, d, "snapshots").kinds[0]!.differences).toMatchObject([
      { field: "id", right: "page:moved" },
    ]);
  });
  it("nothing in common is not 100 % agreement", () => {
    const e = sample();
    e.structure.pages = e.structure.routes = [];
    expect(compareIR(sample(), e, "adapters").agreement).toBeNull();
  });
  it("the content hash ignores the clock; the document hash does not", () => {
    const [a, b] = [sample(), sample()];
    b.manifest.generatedAt = "2027-01-01T00:00:00Z";
    expect(contentHash(a)).toBe(contentHash(b));
    expect(documentHash(a)).not.toBe(documentHash(b));
  });
});
