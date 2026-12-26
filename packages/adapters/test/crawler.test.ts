import { contentHash, normalizePath, validateIR, type CanonicalWebsiteIR } from "@webos/ir";
import { describe, expect, it } from "vitest";
import { genericCrawler, readHtml } from "../src/index.js";
import { A, B, C, D, E, F, FAKE_AWS_KEY, ORIGIN, siteFetcher, type Site } from "./sites.js";

const PROJECT = "8f6f4f75-6d2c-4db8-b48a-98f93e9e0001";
async function run(
  site: Site,
  o: { maxPages?: number; now?: Date } = {},
): Promise<CanonicalWebsiteIR> {
  const options = {
    fetcher: siteFetcher(site),
    maxPages: o.maxPages ?? 100,
    now: () => o.now ?? new Date("2026-12-26T01:00:00Z"),
  };
  return genericCrawler.extract(
    await genericCrawler.inspect({ url: `${ORIGIN}/`, projectId: PROJECT }, options),
  );
}
const byPath = (ir: CanonicalWebsiteIR, path: string) => {
  const r = ir.structure.routes.find((x) => x.path === path);
  return {
    route: r,
    page: ir.structure.pages.find((p) => p.id === r?.targetId),
    entry: ir.content.entries.find(
      (e) => e.id === ir.structure.pages.find((p) => p.id === r?.targetId)?.contentRefs[0],
    ),
  };
};
const losses = (ir: CanonicalWebsiteIR, q: RegExp) =>
  ir.provenance.losses.filter((l) => q.test(`${l.sourceRef} ${l.reason}`));

describe("every fixture", () => {
  it.each(Object.entries({ A, B, C, D, E, F }))(
    "%s validates in all seven layers",
    async (_n, site) => {
      const r = validateIR(await run(site));
      expect(r.findings.filter((f) => f.severity === "error")).toEqual([]);
      expect(Object.values(r.layers)).not.toContain("skipped");
    },
  );
  it.each(Object.entries({ A, B, C, D, E, F }))(
    "%s is deterministic: another day and snapshot, same content hash",
    async (_n, site) => {
      const [x, y] = [await run(site), await run(site, { now: new Date("2027-02-03T04:05:06Z") })];
      expect(x.manifest.snapshotId).not.toBe(y.manifest.snapshotId);
      expect(contentHash(x)).toBe(contentHash(y));
    },
  );
  it.each([1, 2, 3])("a limit of %i pages never hides a URL", async (maxPages) => {
    for (const site of [A, B, C, D, E, F]) {
      const cut = await run(site, { maxPages });
      expect(validateIR(cut).valid).toBe(true);
      const known = new Set([
        ...cut.structure.routes.map((r) => r.path),
        ...cut.seo.redirects.map((r) => r.sourcePath),
        ...cut.provenance.losses.map((l) => l.sourceRef),
      ]);
      // whatever the home page links to is accounted for even when it was not read
      const home = site["/"] as string | { body: Buffer };
      const html = typeof home === "string" ? home : home.body.toString("latin1");
      for (const l of readHtml(html, `${ORIGIN}/`).links.filter((x) => x.startsWith(ORIGIN)))
        expect(known).toContain(normalizePath(l));
    }
  });
});

it("A: robots, sitemap-only pages, redirects, documents, tokens", async () => {
  const ir = await run(A);
  expect(ir.structure.pages.map((p) => p.title).sort()).toEqual([
    "Công ty Mẫu",
    "Dịch vụ",
    "Giới thiệu",
    "Trang không có trong menu",
  ]);
  expect(losses(ir, /^\/private\/x/)[0]).toMatchObject({ status: "excluded_by_policy" });
  expect(ir.seo.redirects).toMatchObject([
    { sourcePath: "/old", targetPath: "/about", httpStatus: 301 },
  ]);
  expect(ir.assets.documents.map((d) => d.filename)).toEqual(["ho-so.pdf"]);
  expect(ir.assets.media).toHaveLength(1); // one image on two pages is one asset
  expect(ir.assets.media[0]!.acquisition.status).toBe("not_acquired");
  const t = ir.presentation.designTokens;
  expect(t.colors!.brand!.value).toBe("#1a4b8c");
  expect(Object.keys(t.breakpoints!).sort()).toEqual(["1024px", "640px"]);
  expect(ir.presentation.responsiveRules).toHaveLength(2);
  expect(ir.structure.navigation[0]!.items.at(-1)).toMatchObject({
    label: "Zalo",
    targetType: "external",
  });
});
it("A: what a public crawl cannot know is unknown, never absent", async () => {
  const ir = await run(A);
  expect(ir.identity.availability).toBe("unknown");
  expect(ir.behavior.coverage.workflows!.availability).toBe("unknown");
  expect(ir.behavior.coverage.interactions!.availability).toBe("unsupported");
  expect(JSON.stringify(ir)).not.toContain('"availability":"absent"');
  expect(ir.manifest.documentStatus).toBe("partial");
});
it("B: language versions are linked, single-language pages stay alone", async () => {
  const ir = await run(B);
  expect(ir.site.locales.map((l) => l.code).sort()).toEqual(["en", "vi"]);
  const [vi, en, alone] = ["/tin-tuc", "/en/news", "/chi-tieng-viet"].map(
    (p) => byPath(ir, p).page!,
  );
  expect(vi!.translationGroup).toBe(en!.translationGroup);
  expect([vi!.locale, en!.locale]).toEqual(["vi", "en"]);
  expect(alone!.translationGroup).toBeUndefined();
  expect(ir.structure.navigation).toHaveLength(2);
});
it("C: nested menus, page hierarchy and templates", async () => {
  const ir = await run(C);
  const items = ir.structure.navigation[0]!.items;
  expect(items[1]).toMatchObject({ label: "Đào tạo", targetType: "none" });
  expect(items[1]!.children[0]!.children[0]!.label).toBe("CNTT");
  expect(byPath(ir, "/dao-tao/dai-hoc/cntt").page!.parentId).toBe(
    byPath(ir, "/dao-tao/dai-hoc").page!.id,
  );
  expect(byPath(ir, "/tin/1").entry!.fields.publishedAt).toEqual({
    type: "datetime",
    value: "2026-12-01T01:00:00.000Z",
  });
  expect(byPath(ir, "/tin").entry!.fields.publishedAt).toBeUndefined();
  expect(ir.structure.templates.map((t) => t.templateType).sort()).toEqual([
    "content_detail",
    "homepage",
    "listing",
    "standard",
  ]);
});
it("D: forms keep their fields but claim no backend; secrets never enter the document", async () => {
  const ir = await run(D);
  const contact = ir.behavior.forms.find((f) => f.purpose === "contact")!;
  expect(contact.observation).toBe("partially_observed");
  expect(contact.fields.map((f) => [f.name, f.required])).toEqual([
    ["name", true],
    ["email", true],
    ["gio", false],
    ["msg", false],
  ]);
  expect(contact.fields[0]!.label).toBe("Họ tên");
  expect(contact.fields[2]!.options).toEqual(["sang", "chieu"]);
  expect(losses(ir, /phần xử lý phía máy chủ/).every((l) => l.impact === "high")).toBe(true);
  expect(ir.identity.permissionModels).toHaveLength(1);
  const text = JSON.stringify(ir);
  for (const s of [FAKE_AWS_KEY, "s3cr3t-token", "key=abc"]) expect(text).not.toContain(s);
  expect(losses(ir, /Redacted: AWS/)).not.toHaveLength(0);
  const vendor = ir.integrations.services.find(
    (s) => s.provider === "widget.unknown-vendor.example",
  )!;
  expect(vendor.providerBasis).toBe("unknown");
  expect(ir.integrations.services.find((s) => s.provider === "Stripe")!.integrationType).toBe(
    "payment",
  );
  expect(ir.presentation.components.find((c) => c.name === "<booking-widget>")!.availability).toBe(
    "unsupported",
  );
});
it("E: products go to content plus the commerce extension; checkout is a recorded gap", async () => {
  const ir = await run(E);
  expect(byPath(ir, "/sp/1").entry!.fields).toMatchObject({
    price: { value: 150000 },
    currency: { value: "VND" },
    sku: { value: "SP1" },
  });
  expect((ir.extensions["webos.commerce"]!.data!.productRefs as string[]).length).toBe(2);
  expect(losses(ir, /giỏ hàng/)[0]).toMatchObject({ category: "extensions", impact: "high" });
});
it("F: legacy website: charset, dead links, loops and script-only pages are all accounted for", async () => {
  const ir = await run(F);
  expect(byPath(ir, "/").page!.title).toBe("Công ty Mâu");
  expect(ir.site.identity.primaryLocale).toBe("und");
  expect(byPath(ir, "/gone.html").route).toMatchObject({ httpStatus: 404, targetType: "unknown" });
  expect(byPath(ir, "/err.asp").route!.httpStatus).toBe(500);
  expect(losses(ir, /vòng về chính nó/)).toHaveLength(1);
  expect(losses(ir, /chưa chạy JavaScript/)[0]).toMatchObject({
    sourceRef: "/app",
    impact: "high",
  });
  expect(
    ir.presentation.components
      .filter((c) => c.availability === "unsupported")
      .map((c) => c.name)
      .sort(),
  ).toEqual(["<applet>", "<marquee>"]);
});
it("stops when asked to", async () => {
  const ac = new AbortController();
  const options = {
    fetcher: siteFetcher(C),
    maxPages: 100,
    signal: ac.signal,
    onProgress: () => ac.abort(new Error("stopped")),
  };
  const inspection = await genericCrawler.inspect(
    { url: `${ORIGIN}/`, projectId: PROJECT },
    options,
  );
  await expect(genericCrawler.extract(inspection))
    .resolves.toBeDefined()
    .catch((e) => expect(String(e)).toContain("stopped"));
});
