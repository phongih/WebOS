/* Replays what a real WordPress 7.2 answered (dev/wordpress/record.sh). No PHP needed. */
import { compareIR, contentHash, validateIR, type CanonicalWebsiteIR } from "@webos/ir";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  genericCrawler,
  replayFetcher,
  wordpressAdapter,
  type Recording,
  type SourceAdapter,
} from "../src/index.js";

const PROJECT = "8f6f4f75-6d2c-4db8-b48a-98f93e9e0001";
const URL_ = "http://127.0.0.1:8091/";
const rec = (n: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../fixtures/wordpress-7.2/${n}.recording.json`, import.meta.url),
      "utf8",
    ),
  ) as Recording;
const run = async (a: SourceAdapter, r: Recording, maxPages = 200) =>
  a.extract(
    await a.inspect({ url: URL_, projectId: PROJECT }, { fetcher: replayFetcher(r), maxPages }),
  );

let crawl: CanonicalWebsiteIR, anon: CanonicalWebsiteIR, auth: CanonicalWebsiteIR;
beforeAll(async () => {
  crawl = await run(genericCrawler, rec("crawler"));
  anon = await run(wordpressAdapter(), rec("wordpress-anonymous"));
  auth = await run(wordpressAdapter({ authorized: true }), rec("wordpress-authorized"));
});

describe("WordPress reference adapter", () => {
  it("all three documents are valid and deterministic", async () => {
    for (const ir of [crawl, anon, auth])
      expect(validateIR(ir).findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(contentHash(await run(wordpressAdapter(), rec("wordpress-anonymous")))).toBe(
      contentHash(anon),
    );
  });
  it("maps types, hierarchy, taxonomies and media", () => {
    expect(anon.content.types.map((t) => t.sourceRefs![0]!.sourceId).sort()).toEqual([
      "page",
      "post",
      "service",
    ]);
    const team = anon.structure.pages.find((p) => p.title === "Đội ngũ")!;
    expect(anon.structure.pages.find((p) => p.id === team.parentId)!.title).toBe("Giới thiệu");
    const hoiThao = anon.content.taxonomies.find((t) => t.name === "Hội thảo")!;
    expect(anon.content.taxonomies.find((t) => t.id === hoiThao.parentId)!.name).toBe("Sự kiện");
    const post = anon.content.entries.find((e) => e.title === "Lễ tổng kết năm học 2026")!;
    expect(
      anon.assets.media.find(
        (m) => m.id === (post.fields.featuredImage as { value: string }).value,
      )!.metadata!.altText,
    ).toBe("Lễ tổng kết năm học");
  });
  it("source ids are references, never canonical ids", () => {
    for (const p of anon.structure.pages)
      expect(p.id).not.toMatch(new RegExp(`[:-]${p.sourceRefs![0]!.sourceId}$`));
  });
  it("without a credential the menu is unknown; with one it is read with its nesting", () => {
    expect(anon.structure.coverage.navigation!.availability).toBe("unknown");
    expect(
      anon.provenance.losses.some((l) => l.sourceRef === "wp/v2/menus" && l.impact === "high"),
    ).toBe(true);
    expect(
      auth.structure.navigation[0]!.items.find((i) => i.label === "Về chúng tôi")!.children.map(
        (c) => c.label,
      ),
    ).toEqual(["Đội ngũ", "Lịch sử"]);
    expect(auth.structure.pages.find((p) => p.title.startsWith("Bảng giá"))!.status).toBe("draft");
    expect(auth.site.identity.primaryLocale).toBe("vi");
  });
  it("no users, no protected content, no credential", () => {
    const text = JSON.stringify([anon, auth]);
    expect(text).not.toContain("admin@example.com");
    expect(text).not.toContain("Nội dung được bảo vệ.");
    expect(anon.identity.userProfiles).toEqual([]);
    expect(anon.provenance.losses.find((l) => l.sourceRef === "wp/v2/users")!.status).toBe(
      "excluded_by_policy",
    );
  });
  it("a leftover shortcode, custom fields and a plugin API are recorded", () => {
    for (const ref of [/\[dat_lich\]/, /^service \d+ meta$/, /^demo-booking\/v1$/])
      expect(anon.provenance.losses.some((l) => ref.test(l.sourceRef))).toBe(true);
    expect(JSON.stringify(anon.extensions["source.wordpress"]!.data!.entryMeta)).toContain(
      "4500000",
    );
  });
  it("field labels leave out the options; comment and post-password forms are not contact or login", () => {
    const form = anon.behavior.forms.find((f) => f.purpose === "contact")!;
    expect(form.fields.map((f) => f.label)).toEqual(["Họ tên", "Email", "Khoá học", "Lời nhắn"]);
    expect(crawl.behavior.forms.map((f) => f.purpose).sort()).toEqual([
      "comment",
      "contact",
      "protected_content",
      "search",
    ]);
  });
  it("a limit is accounted for", async () => {
    const cut = await run(wordpressAdapter(), rec("wordpress-anonymous"), 2);
    expect(validateIR(cut).valid).toBe(true);
    expect(
      cut.provenance.losses.filter((l) => /còn \d+ mục/.test(l.reason)).length,
    ).toBeGreaterThan(2);
  });
});

describe("cross-adapter conformance (IR-015)", () => {
  it("every published page and route the API knows is the same entity in the crawl", () => {
    const c = compareIR(anon, crawl, "adapters");
    const kind = (k: string) => c.kinds.find((x) => x.kind === k)!;
    expect(kind("page").onlyLeft).toEqual([]);
    expect(kind("route").onlyLeft).toEqual([]);
    for (const k of ["asset", "document", "form", "integration"])
      expect([k, kind(k).onlyLeft, kind(k).differences]).toEqual([k, [], []]);
    expect(kind("page").matched).toBe(12);
  });
  it("the remaining disagreements are the known ones", () => {
    const d = compareIR(anon, crawl, "adapters").kinds.flatMap((k) =>
      k.differences.map((x) => `${k.kind}.${x.field}: ${x.left} ≠ ${x.right}`),
    );
    expect([...new Set(d)].sort()).toEqual([
      "entry.title: Trang chủ ≠ Trung tâm Mẫu", // the theme shows the site name as the home heading
      "entry.title: Tài liệu nội bộ ≠ Protected: Tài liệu nội bộ",
      "page.title: Trang chủ ≠ Trung tâm Mẫu",
      "page.title: Tài liệu nội bộ ≠ Protected: Tài liệu nội bộ",
      "route.targetType: taxonomy ≠ page", // from outside, a category page is just a page
    ]);
  });
  it("each approach sees something the other cannot", () => {
    expect(crawl.structure.pages.some((p) => p.title === "Cảm nhận của học viên A")).toBe(true); // type not in REST
    expect(anon.structure.pages.some((p) => p.title === "Cảm nhận của học viên A")).toBe(false);
    expect(crawl.seo.redirects.map((r) => r.sourcePath)).toEqual(["/gioi-thieu-cu"]);
    expect(anon.seo.coverage.redirects!.availability).toBe("unknown");
  });
});
