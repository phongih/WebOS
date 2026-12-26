/* Generic public crawler: what any visitor can see over HTTP, and an honest list of what it cannot. */
import {
  canonicalId,
  IRBuilder,
  normalizePath,
  validateIR,
  type CanonicalWebsiteIR,
  type DesignTokens,
  type FieldValue,
  type NavigationItem,
  type Redirect,
} from "@webos/ir";
import { randomUUID } from "node:crypto";
import { readCss } from "./css.js";
import type { ProfileDeclaration, SourceAdapter, SourceInspectionResult } from "./contract.js";
import { decodeHtml, isDocument, readHtml, type HtmlFacts, type MenuItem } from "./html.js";
import { locale, Mapper } from "./mapper.js";
import { BlockedTargetError, type FetchResult } from "./net.js";
import { parseRobots } from "./robots.js";

const NAME = "generic-crawler";
const VERSION = "0.1.0";
const MAX_QUERY_VARIANTS = 5;
const MAX_STYLESHEETS = 20;
const unknown = (reason: string) => ({ availability: "unknown" as const, reason });
const unsupported = (reason: string) => ({ availability: "unsupported" as const, reason });

export const PUBLIC_CRAWL: ProfileDeclaration = {
  profile: "public_crawl",
  can: [
    "Trang và URL công khai",
    "Menu",
    "Chuyển hướng",
    "Thẻ SEO",
    "Trường của biểu mẫu",
    "Biến CSS, điểm ngắt",
    "Dịch vụ nhúng phía trình duyệt",
  ],
  cannot: [
    "Trang sau đăng nhập, bản nháp",
    "Nội dung do JavaScript dựng",
    "Xử lý phía máy chủ",
    "Vai trò và người dùng",
    "Webhook, API phía máy chủ",
  ],
  coverage: {
    structure: {
      pages: unknown("Không đọc được trang nào"),
      routes: unknown("Không đọc được URL nào"),
      navigation: unknown("Không thấy menu nào trong HTML công khai"),
      templates: unknown("Không đủ trang để nhận ra khuôn mẫu"),
    },
    content: {
      types: unknown("Không thấy nội dung nào để phân loại"),
      entries: unknown("Không đọc được nội dung nào"),
      taxonomies: unknown("HTML công khai không cho biết đâu là chuyên mục, đâu là trang thường"),
      relationships: unknown("Quan hệ nội dung không được khai báo trong HTML công khai"),
    },
    presentation: {
      designTokens: unknown("Không đọc được biến thiết kế nào từ CSS"),
      components: unknown("Không nhận ra khối giao diện nào"),
      layouts: unknown("Không nhận ra bố cục nào"),
      responsiveRules: unknown("CSS đã đọc không có quy tắc theo bề rộng màn hình"),
    },
    assets: {
      media: unknown("Không thấy ảnh hay video trên các trang đã đọc"),
      documents: unknown("Không thấy liên kết tới tài liệu trên các trang đã đọc"),
      assetRelationships: unknown("Không có tệp nào để liên kết"),
    },
    behavior: {
      interactions: unsupported(
        "Trình thu thập không chạy JavaScript nên không quan sát được tương tác",
      ),
      forms: unknown(
        "Không thấy biểu mẫu trên các trang đã đọc; vẫn có thể có ở trang sau đăng nhập",
      ),
      workflows: unknown("Quy trình phía máy chủ không nhìn thấy được từ bên ngoài"),
      businessRules: unknown("Quy tắc nghiệp vụ không nhìn thấy được từ bên ngoài"),
    },
    identity: {
      userProfiles: unknown(
        "Không thấy hồ sơ người dùng công khai; không có nghĩa là không có hệ thống người dùng",
      ),
      roles: unknown("Vai trò không nhìn thấy được từ bên ngoài"),
      permissionModels: unknown(
        "Không thấy trang đăng nhập; không có nghĩa là không có khu vực riêng",
      ),
    },
    integrations: {
      services: unknown(
        "Không thấy dịch vụ bên thứ ba trong HTML; tích hợp phía máy chủ không nhìn thấy được",
      ),
      apis: unknown("Không quan sát được lời gọi API"),
      webhooks: unknown("Webhook không nhìn thấy được từ bên ngoài"),
      dependencies: unknown("Phụ thuộc phía máy chủ không nhìn thấy được từ bên ngoài"),
    },
    seo: {
      metadata: unknown("Không đọc được trang nào"),
      redirects: unknown(
        "Không gặp chuyển hướng nào; chuyển hướng cũ không còn liên kết tới thì không thể biết",
      ),
      canonicalUrls: unknown("Không trang nào khai báo canonical"),
      structuredData: unknown("Không trang nào có JSON-LD"),
    },
  },
};

interface Crawled {
  path: string;
  url: string;
  status: number;
  evidence: string;
  facts: HtmlFacts | null;
}

export const genericCrawler: SourceAdapter = {
  name: NAME,
  version: VERSION,
  profiles: [PUBLIC_CRAWL],
  async identify(input, { fetcher }) {
    let r = await fetcher.get(input.url);
    for (let i = 0; i < 5 && r.status >= 300 && r.status < 400 && r.headers.location; i++)
      r = await fetcher.get(new URL(r.headers.location, r.url).href);
    const html = decodeHtml(r.body, r.headers["content-type"]);
    const f = readHtml(html, r.url);
    const m = /^(wordpress|drupal|joomla|wix|squarespace)[^\d]*([\d.]+)?/i.exec(f.generator ?? "");
    if (m)
      return {
        detected: true,
        platform: m[1]!.toLowerCase(),
        version: m[2] ?? null,
        confidence: 0.95,
        reasons: [`meta generator: ${f.generator}`],
      };
    return {
      detected: r.status < 400 && f.textLength > 0,
      platform: "unknown",
      version: null,
      confidence: 0.3,
      reasons: ["Không có dấu hiệu nền tảng trong HTML"],
    };
  },
  async inspect(input, options) {
    return {
      input,
      options,
      detection: await this.identify(input, options),
      profile: PUBLIC_CRAWL,
    };
  },
  extract: crawl,
  validate: async (ir) => validateIR(ir),
};

async function crawl({
  input,
  options,
  detection,
}: SourceInspectionResult): Promise<CanonicalWebsiteIR> {
  const { fetcher, maxPages, signal } = options;
  const now = options.now ?? (() => new Date());
  const get = (url: string, maxBytes?: number) =>
    fetcher.get(url, {
      ...(signal ? { signal } : {}),
      ...(maxBytes ? { maxBytes } : {}),
      accept: "text/html,application/xhtml+xml,*/*;q=0.5",
    });

  // The start URL decides which origin is the website; the hosts it redirects from are aliases.
  const aliases: URL[] = [];
  let start = new URL(input.url);
  let first = await get(start.href);
  for (
    let i = 0;
    i < 5 && first.status >= 300 && first.status < 400 && first.headers.location;
    i++
  ) {
    const next = new URL(first.headers.location, start);
    if (next.origin === start.origin) break; // an ordinary redirect: the crawl below records it
    aliases.push(start);
    start = next;
    first = await get(start.href);
  }
  const origin = start.origin;
  const same = (u: string) => new URL(u).origin === origin;

  const b = new IRBuilder(
    {
      snapshotId: options.snapshotId ?? randomUUID(),
      projectId: input.projectId,
      sourcePlatform: {
        type: detection.platform,
        version: detection.version,
        detectionMethod: detection.reasons.join("; ") || "none",
      },
      sourceAdapter: { name: NAME, version: VERSION },
      generatedAt: now().toISOString(),
      extractionProfile: "public_crawl",
      documentStatus: "partial",
      startUrl: input.url,
    },
    {
      identity: { name: start.hostname, primaryLocale: "und", supportedLocales: [] },
      domains: [],
      locales: [],
      settings: { observed: {}, inferred: {} },
    },
    `${NAME}@${VERSION}`,
  );
  const { ir } = b;
  const map = new Mapper(b, origin);
  const src = b.source("website", origin);
  const evidenceOf = (r: FetchResult, path: string, complete = !r.truncated) =>
    b.evidence({
      key: path,
      evidenceType: "http_response",
      sourceRef: src,
      capturedAt: now().toISOString(),
      method: "http_get",
      description: `GET ${path} → ${r.status}`,
      bytes: r.body,
      complete,
    });
  const failure = (
    path: string,
    e: unknown,
    category: "structure" | "presentation" = "structure",
  ) => {
    signal?.throwIfAborted();
    b.loss({
      sourceRef: path,
      targetRef: null,
      category,
      status: e instanceof BlockedTargetError ? "excluded_by_policy" : "requires_human_review",
      reason: `Không đọc được ${path}: ${(e as Error).message}`,
      impact: "medium",
    });
  };

  // robots.txt and sitemap first
  let allowed = (_path: string) => true;
  let sitemaps: string[] = [];
  try {
    const r = await get(`${origin}/robots.txt`);
    if (r.status === 200 && !/html/.test(r.headers["content-type"] ?? "")) {
      evidenceOf(r, "/robots.txt");
      const robots = parseRobots(r.body.toString("utf8"));
      allowed = robots.allowed;
      sitemaps = robots.sitemaps;
      ir.site.settings.observed.robotsTxt = true;
    } else if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
  } catch (e) {
    failure("/robots.txt", e);
  }
  // Pages are identified by their normalized path but requested as they were written: `/about` and
  // `/about/` are one page, and asking for the wrong spelling only earns a redirect.
  const queue: { path: string; url: string }[] = [{ path: normalizePath(start), url: start.href }];
  const seen = new Set(queue.map((q) => q.path));
  const variants = new Map<string, number>();
  const enqueue = (u: string) => {
    const path = normalizePath(u);
    if (seen.has(path)) return;
    seen.add(path);
    if (path.includes("?")) {
      const p = path.split("?")[0]!;
      const n = (variants.get(p) ?? 0) + 1;
      variants.set(p, n);
      if (n > MAX_QUERY_VARIANTS)
        return b.loss({
          sourceRef: path,
          targetRef: null,
          category: "structure",
          status: "unmapped",
          reason: `Quá ${MAX_QUERY_VARIANTS} biến thể tham số của ${p}`,
          impact: "low",
        });
    }
    queue.push({ path, url: u });
  };
  const maps = [...new Set(sitemaps.length ? sitemaps : [`${origin}/sitemap.xml`])];
  for (let i = 0; i < maps.length && i < 20; i++) {
    try {
      if (!same(maps[i]!)) continue;
      const r = await get(maps[i]!);
      if (r.status !== 200) continue;
      const path = normalizePath(maps[i]!);
      evidenceOf(r, path);
      ir.site.settings.observed.sitemap = maps[0]!;
      const xml = r.body.toString("utf8");
      for (const m of xml.matchAll(
        /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/g,
      )) {
        const u = m[1]!.replace(/&amp;/g, "&");
        if (!URL.canParse(u)) continue;
        if (/<sitemapindex/.test(xml)) maps.push(u);
        else if (same(u)) enqueue(u);
      }
    } catch (e) {
      failure(maps[i]!, e);
    }
  }
  if (maps.length > 20)
    b.loss({
      sourceRef: "sitemap",
      targetRef: null,
      category: "structure",
      status: "unmapped",
      reason: `Còn ${maps.length - 20} sitemap con chưa đọc`,
      impact: "medium",
    });

  const pages: Crawled[] = [];
  const documents = new Map<string, string[]>();
  let done = 0;
  while (queue.length) {
    const { path, url } = queue.shift()!;
    if (isDocument(path.split("?")[0]!)) {
      if (!documents.has(path)) documents.set(path, []);
      continue;
    }
    if (!allowed(path)) {
      b.loss({
        sourceRef: path,
        targetRef: null,
        category: "structure",
        status: "excluded_by_policy",
        reason: "robots.txt không cho đọc",
        impact: "medium",
      });
      continue;
    }
    if (done >= maxPages) {
      b.loss({
        sourceRef: path,
        targetRef: null,
        category: "structure",
        status: "unmapped",
        reason: `Đã đạt giới hạn ${maxPages} trang; URL này chưa được đọc`,
        impact: "medium",
      });
      continue;
    }
    done++;
    options.onProgress?.({ done, queued: queue.length, current: path });
    let r: FetchResult;
    try {
      r = await get(url);
      // Same page, other spelling (trailing slash, index.html): follow it, it is not a redirect of the site.
      for (let hop = 0; hop < 3 && r.status >= 300 && r.status < 400 && r.headers.location; hop++) {
        const next = new URL(r.headers.location, r.url);
        if (next.origin !== origin || normalizePath(next) !== path || next.href === r.url) break;
        r = await get(next.href);
      }
    } catch (e) {
      failure(path, e);
      continue;
    }
    const evidence = evidenceOf(r, path);
    if (
      r.status >= 300 &&
      r.status < 400 &&
      r.headers.location &&
      URL.canParse(r.headers.location, r.url)
    ) {
      const to = new URL(r.headers.location, r.url);
      const target = to.origin === origin ? normalizePath(to) : to.href;
      if (target !== path && [301, 302, 303, 307, 308].includes(r.status))
        ir.seo.redirects.push({
          id: canonicalId("redirect", path),
          sourcePath: path,
          targetPath: target,
          httpStatus: r.status as Redirect["httpStatus"],
          source: "observed",
          evidenceRefs: [evidence],
        });
      if (target === path)
        b.loss({
          sourceRef: path,
          targetRef: null,
          category: "structure",
          status: "requires_human_review",
          reason: `${path} chuyển hướng vòng về chính nó, không đọc được`,
          impact: "medium",
          evidenceRefs: [evidence],
        });
      else if (to.origin === origin) enqueue(to.href);
      continue;
    }
    const html = /html/.test(r.headers["content-type"] ?? "text/html");
    if (r.status !== 200 || !html) {
      pages.push({ path, url: r.url, status: r.status, evidence, facts: null });
      b.loss(
        r.status === 200
          ? {
              sourceRef: path,
              targetRef: canonicalId("route", path),
              category: "structure",
              status: "unmapped",
              reason: `Không phải trang HTML (${(r.headers["content-type"] ?? "").split(";")[0]})`,
              impact: "low",
              evidenceRefs: [evidence],
            }
          : {
              sourceRef: path,
              targetRef: canonicalId("route", path),
              category: "structure",
              status: "requires_human_review",
              reason: `Liên kết trả về HTTP ${r.status}`,
              impact: r.status >= 500 ? "medium" : "low",
              evidenceRefs: [evidence],
            },
      );
      continue;
    }
    if (r.truncated)
      b.loss({
        sourceRef: path,
        targetRef: null,
        category: "content",
        status: "partially_mapped",
        reason: "Trang quá lớn, chỉ đọc phần đầu",
        impact: "medium",
        evidenceRefs: [evidence],
      });
    const facts = readHtml(decodeHtml(r.body, r.headers["content-type"]), r.url);
    pages.push({ path, url: r.url, status: 200, evidence, facts });
    for (const l of facts.links) if (same(l)) enqueue(l);
    for (const l of facts.links)
      if (same(l) && isDocument(new URL(l).pathname))
        documents.set(normalizePath(l), [...(documents.get(normalizePath(l)) ?? []), path]);
  }

  // ── site ───────────────────────────────────────────────────────────────────────────────────
  const live = pages.filter((p): p is Crawled & { facts: HtmlFacts } => !!p.facts);
  const home = live.find((p) => p.path === normalizePath(start)) ?? live[0];
  const primary = locale(home?.facts.lang);
  const localeOf = (p: Crawled & { facts: HtmlFacts }) =>
    p.facts.lang ? locale(p.facts.lang) : primary;
  const locales = [...new Set([primary, ...live.map(localeOf)])];
  ir.site.identity = {
    name: home?.facts.siteName ?? home?.facts.title ?? start.hostname,
    ...(home?.facts.description ? { description: home.facts.description } : {}),
    primaryLocale: primary,
    supportedLocales: locales,
  };
  ir.site.locales = locales.map((code) => ({ code, isDefault: code === primary }));
  const domain = (u: URL, isPrimary: boolean) => ({
    hostname: u.hostname,
    protocol: u.protocol.slice(0, -1) as "http" | "https",
    isPrimary,
    ...(u.port ? { port: Number(u.port) } : {}),
  });
  ir.site.domains = [domain(start, true), ...aliases.map((a) => domain(a, false))];
  ir.site.settings.observed.indexingEnabled =
    allowed("/") && !/noindex/i.test(home?.facts.robots ?? "");
  // Paths are stored without a trailing slash; how the website really spells them matters for SEO.
  const deep = live.filter((p) => p.path !== "/" && !/[.?]/.test(p.path));
  if (deep.length)
    ir.site.settings.observed.trailingSlash =
      deep.filter((p) => new URL(p.url).pathname.endsWith("/")).length * 2 > deep.length;
  if (primary === "und")
    b.loss({
      sourceRef: "/",
      targetRef: null,
      category: "site",
      status: "requires_human_review",
      reason: "Trang chủ không khai báo ngôn ngữ (thiếu thuộc tính lang)",
      impact: "medium",
    });

  // ── pages, routes, entries ─────────────────────────────────────────────────────────────────
  const byPath = new Map(live.map((p) => [p.path, p]));
  const canonicalOf = (p: Crawled & { facts: HtmlFacts }) => {
    const c = p.facts.canonical;
    const path = c && same(c) ? normalizePath(c) : p.path;
    return path !== p.path && byPath.has(path) ? path : p.path;
  };
  const pageId = (path: string) => canonicalId("page", path, path === "/" ? "home" : path);
  const kinds = new Map<string, { id: string; name: string }>();
  const groupOf = new Map<string, string>();
  for (const p of live) {
    const alt = p.facts.alternates
      .filter((a) => a.locale !== "x-default" && same(a.url))
      .map((a) => normalizePath(a.url));
    if (alt.length > 1 && alt.includes(p.path)) groupOf.set(p.path, [...alt].sort()[0]!);
  }
  const usedGroups = new Set<string>();
  const products: string[] = [];
  const sheets = new Map<string, string>();
  for (const p of live) {
    const f = p.facts;
    const canonical = canonicalOf(p);
    const own = canonical === p.path;
    const id = pageId(canonical);
    const loc = localeOf(p);
    const ev = [p.evidence];
    const refs = [{ adapter: NAME, entityType: "url", sourceId: p.path }];
    ir.structure.routes.push({
      id: canonicalId("route", p.path, p.path === "/" ? "home" : p.path),
      path: p.path,
      locale: own ? loc : localeOf(byPath.get(canonical)!),
      targetType: "page",
      targetId: id,
      httpStatus: p.status,
      isCanonical: own,
      basis: "observed",
      evidenceRefs: ev,
    });
    if (!own) continue;
    const title = f.h1 ?? (f.title || p.path);
    const types = f.jsonLd.flatMap((j) => j.types);
    const listing = f.components.some((c) => c.type === "article_list" || c.type === "card");
    const kind = types.includes("Product")
      ? "product"
      : types.includes("Event")
        ? "event"
        : f.isArticle
          ? "article"
          : "page";
    const [pageType, confidence] =
      p.path === "/"
        ? ["homepage", 0.99]
        : kind !== "page"
          ? ["content_detail", 0.9]
          : listing
            ? ["listing", 0.7]
            : ["standard", 0.6];
    const slug = p.path.split("?")[0]!.split("/").pop();
    const segments = p.path.split("?")[0]!.split("/").filter(Boolean);
    let parent: string | null = null;
    for (let i = segments.length - 1; i > 0 && !parent; i--) {
      const up = byPath.get(`/${segments.slice(0, i).join("/")}`);
      if (up && canonicalOf(up) === up.path && localeOf(up) === loc) parent = up.path;
    }
    const contentId = canonicalId("content", p.path, p.path === "/" ? "home" : p.path);
    const templateKey = `${pageType} ${f.regions.join(",")}`;
    const templateId = canonicalId("template", templateKey, pageType as string);
    const group = groupOf.get(p.path);
    const inGroup = group !== undefined && !usedGroups.has(`${group} ${loc}`);
    if (inGroup) usedGroups.add(`${group} ${loc}`);
    ir.structure.pages.push({
      id,
      sourceRefs: refs,
      evidenceRefs: ev,
      title,
      ...(slug ? { slug } : {}),
      locale: loc,
      pageType: pageType as string,
      parentId: parent ? pageId(parent) : null,
      templateRef: templateId,
      contentRefs: [contentId],
      ...(inGroup ? { translationGroup: pageId(group).replace("page:", "group:") } : {}),
      status: "published",
      availability: "present",
      observation:
        f.textLength < 200 && f.scriptCount > 0 ? "partially_observed" : "fully_observed",
    });
    b.interpret({
      entityRef: id,
      interpretationType: "page_type",
      result: pageType as string,
      confidence: confidence as number,
      evidenceRefs: ev,
    });
    if (parent)
      b.interpret({
        entityRef: id,
        interpretationType: "page_hierarchy",
        result: `Con của ${parent} (suy từ đường dẫn)`,
        confidence: 0.7,
        evidenceRefs: ev,
      });
    if (f.textLength < 200 && f.scriptCount > 0)
      b.loss({
        sourceRef: p.path,
        targetRef: id,
        category: "content",
        status: "unsupported",
        reason: "Trang gần như trống khi chưa chạy JavaScript; cần đọc bằng trình duyệt",
        impact: "high",
        evidenceRefs: ev,
      });

    if (!ir.structure.templates.some((t) => t.id === templateId)) {
      ir.structure.templates.push({
        id: templateId,
        name: `Khuôn ${pageType}`,
        templateType: pageType as string,
        regions: f.regions.map((role) => ({
          id: canonicalId("region", `${templateKey} ${role}`, role),
          role,
        })),
        observation: "inferred",
        evidenceRefs: ev,
      });
      b.interpret({
        entityRef: templateId,
        interpretationType: "template_grouping",
        result: `Các trang cùng kiểu có chung vùng: ${f.regions.join(", ") || "không có vùng ngữ nghĩa"}`,
        confidence: 0.6,
        evidenceRefs: ev,
      });
    }

    // content
    const typeId = canonicalId("content-type", kind);
    kinds.set(kind, {
      id: typeId,
      name: { product: "Sản phẩm", event: "Sự kiện", article: "Bài viết", page: "Trang" }[kind]!,
    });
    const fields: Record<string, FieldValue> = {
      body: { type: "rich_text", value: { format: "html", content: f.mainHtml } },
    };
    if (f.description) fields.summary = { type: "text", value: f.description };
    if (f.publishedAt && !Number.isNaN(Date.parse(f.publishedAt)))
      fields.publishedAt = { type: "datetime", value: new Date(f.publishedAt).toISOString() };
    if (kind === "product") {
      products.push(contentId);
      const node = f.jsonLd
        .flatMap((j) => (Array.isArray(j.data) ? j.data : [j.data]))
        .find((n) => (n as Record<string, unknown>)["@type"] === "Product") as
        | { sku?: unknown; offers?: { price?: unknown; priceCurrency?: unknown } }
        | undefined;
      const price = Number(node?.offers?.price);
      if (node?.offers?.price !== undefined && Number.isFinite(price))
        fields.price = { type: "number", value: price };
      if (node?.offers?.priceCurrency)
        fields.currency = { type: "text", value: String(node.offers.priceCurrency) };
      if (node?.sku) fields.sku = { type: "text", value: String(node.sku) };
    }
    const assetIds: string[] = [];
    for (const i of f.images) {
      const a = map.asset(i.url, ev, {
        ...(i.alt ? { metadata: { altText: i.alt } } : {}),
        ...(i.width ? { dimensions: { width: i.width, height: i.height! } } : {}),
      });
      if (!assetIds.includes(a.id)) assetIds.push(a.id);
      map.relateAsset(a.id, id, "page_image", ev);
    }
    ir.content.entries.push({
      id: contentId,
      sourceRefs: refs,
      evidenceRefs: ev,
      typeRef: typeId,
      locale: loc,
      title,
      ...(slug ? { slug } : {}),
      status: "published",
      fields,
      taxonomyRefs: [],
      relationshipRefs: [],
      assetRefs: assetIds,
    });
    b.interpret({
      entityRef: contentId,
      interpretationType: "content_type",
      result: kind,
      confidence: kind === "page" ? 0.6 : kind === "article" ? 0.85 : 0.95,
      evidenceRefs: ev,
    });

    // presentation
    const order: string[] = [];
    const nth = new Map<string, number>();
    for (const c of f.components) {
      const shared = ["header", "footer", "search_interface"].includes(c.type);
      const n = (nth.get(c.type) ?? 0) + 1;
      nth.set(c.type, n);
      const cid = canonicalId(
        "component",
        shared ? c.type : `${p.path} ${c.type} ${n}`,
        `${c.type} ${shared ? "" : p.path}`,
      );
      order.push(cid);
      if (ir.presentation.components.some((x) => x.id === cid)) continue;
      ir.presentation.components.push({
        id: cid,
        componentType: c.type,
        name: c.name,
        properties: c.properties,
        assetRefs: [...new Set(c.images.map((u) => map.asset(u, ev).id))],
        childRefs: [],
        availability: "present",
        evidenceRefs: ev,
      });
      b.interpret({
        entityRef: cid,
        interpretationType: "component_classification",
        result: c.type,
        confidence: c.confidence,
        evidenceRefs: ev,
      });
    }
    f.unsupported.forEach((u, n) => {
      const cid = canonicalId("component", `${p.path} unsupported ${u.tag} ${n}`, u.tag);
      order.push(cid);
      ir.presentation.components.push({
        id: cid,
        componentType: "unsupported",
        name: `<${u.tag}>`,
        properties: { detail: u.detail },
        assetRefs: [],
        childRefs: [],
        availability: "unsupported",
        observation: "unsupported",
        evidenceRefs: ev,
      });
      b.loss({
        sourceRef: `${p.path} <${u.tag}>`,
        targetRef: cid,
        category: "presentation",
        status: "unsupported",
        reason: `Thành phần <${u.tag}> không đọc được bằng HTTP tĩnh`,
        impact: "high",
        evidenceRefs: ev,
      });
    });
    if (order.length)
      ir.presentation.layouts.push({
        id: canonicalId("layout", p.path, p.path === "/" ? "home" : p.path),
        pageRef: id,
        componentRefs: order,
        evidenceRefs: ev,
      });

    // behaviour, integrations, SEO
    for (const x of f.forms) map.form(x, id, p.path, p.evidence);
    for (const x of f.external) map.external(x, id, p.evidence);
    ir.seo.metadata.push({
      id: canonicalId("seo", p.path, p.path === "/" ? "home" : p.path),
      targetId: id,
      ...(f.title ? { title: f.title } : {}),
      ...(f.description ? { description: f.description } : {}),
      ...(f.robots ? { robots: f.robots } : {}),
      ...(Object.keys(f.openGraph).length ? { openGraph: f.openGraph } : {}),
      ...(f.alternates.length ? { alternates: f.alternates } : {}),
      evidenceRefs: ev,
    });
    if (f.canonical)
      ir.seo.canonicalUrls.push({
        id: canonicalId("canonical-url", p.path, p.path === "/" ? "home" : p.path),
        targetId: id,
        url: f.canonical,
        evidenceRefs: ev,
      });
    f.jsonLd.forEach((j, n) =>
      ir.seo.structuredData.push({
        id: canonicalId("structured-data", `${p.path} ${n}`, j.types[0] ?? "json-ld"),
        targetId: id,
        types: j.types,
        data: j.data,
        evidenceRefs: ev,
      }),
    );
    if (f.brokenJsonLd)
      b.loss({
        sourceRef: p.path,
        targetRef: id,
        category: "seo",
        status: "unsupported",
        reason: `${f.brokenJsonLd} khối JSON-LD sai cú pháp`,
        impact: "low",
        evidenceRefs: ev,
      });
    for (const s of f.stylesheets) if (same(s) && !sheets.has(s)) sheets.set(s, p.path);
  }
  for (const [, t] of kinds) {
    const users = ir.content.entries.filter((e) => e.typeRef === t.id);
    ir.content.types.push({
      id: t.id,
      name: t.name,
      observation: "inferred",
      evidenceRefs: users[0]!.evidenceRefs!,
    });
    b.interpret({
      entityRef: t.id,
      interpretationType: "content_type_definition",
      result: t.name,
      confidence: 0.7,
      evidenceRefs: users[0]!.evidenceRefs!,
    });
  }
  for (const p of pages)
    if (!p.facts)
      ir.structure.routes.push({
        id: canonicalId("route", p.path),
        path: p.path,
        locale: primary,
        targetType: "unknown",
        targetId: null,
        httpStatus: p.status,
        isCanonical: false,
        basis: "observed",
        evidenceRefs: [p.evidence],
      });
  for (const [path, from] of documents) {
    const ev = from.map((x) => byPath.get(x)?.evidence).filter((e): e is string => !!e);
    const sitemapEv = ir.provenance.evidence
      .filter((e) => /sitemap/.test(e.description))
      .map((e) => e.id);
    const a = map.asset(origin + path, ev.length ? ev : sitemapEv, { assetType: "document" });
    for (const x of from) {
      const owner = byPath.get(x)!;
      map.relateAsset(a.id, pageId(canonicalOf(owner)), "linked_document", [owner.evidence]);
    }
  }
  if (ir.assets.media.length + ir.assets.documents.length)
    b.loss({
      sourceRef: origin,
      targetRef: null,
      category: "assets",
      status: "partially_mapped",
      reason: `Đã ghi địa chỉ của ${ir.assets.media.length + ir.assets.documents.length} tệp, chưa tải tệp nào về`,
      impact: "medium",
    });

  // ── navigation: menus that repeat, or that the home page shows ─────────────────────────────
  const menus = new Map<
    string,
    { label: string | null; items: MenuItem[]; pages: (Crawled & { facts: HtmlFacts })[] }
  >();
  for (const p of live)
    for (const m of p.facts.menus) {
      const k = JSON.stringify([m.label, m.items]);
      const known = menus.get(k);
      if (known) known.pages.push(p);
      else menus.set(k, { ...m, pages: [p] });
    }
  const routes = new Map(ir.structure.routes.map((r) => [r.path, r.id]));
  const redirect = new Map(ir.seo.redirects.map((r) => [r.sourcePath, r.targetPath]));
  let n = 0;
  for (const [k, m] of menus) {
    if (m.pages.length < 2 && !m.pages.includes(home!)) continue;
    n++;
    const navId = canonicalId("navigation", k, m.label ?? `menu ${n}`);
    const ev = [m.pages[0]!.evidence];
    const items = (xs: MenuItem[], trail: string): NavigationItem[] =>
      xs.map((x, i) => {
        const id = canonicalId("navigation-item", `${navId} ${trail}${i}`, x.label);
        const children = items(x.children, `${trail}${i}.`);
        if (!x.href) return { id, label: x.label, targetType: "none", targetId: null, children };
        if (!same(x.href))
          return {
            id,
            label: x.label,
            targetType: "external",
            targetId: null,
            externalUrl: x.href,
            children,
          };
        const asked = normalizePath(x.href);
        const path = redirect.get(asked) ?? asked;
        let route = routes.get(path);
        if (!route) {
          route = canonicalId("route", path);
          routes.set(path, route);
          ir.structure.routes.push({
            id: route,
            path: path.startsWith("/") ? path : asked,
            locale: primary,
            targetType: "unknown",
            targetId: null,
            httpStatus: null,
            isCanonical: false,
            basis: "inferred",
            evidenceRefs: ev,
          });
          b.interpret({
            entityRef: route,
            interpretationType: "route_existence",
            result: "Có trong menu nhưng chưa được đọc",
            confidence: 0.8,
            evidenceRefs: ev,
          });
        }
        return { id, label: x.label, targetType: "route", targetId: route, children };
      });
    ir.structure.navigation.push({
      id: navId,
      name: m.label ?? `Menu ${n}`,
      locale: localeOf(m.pages[0]!),
      items: items(m.items, ""),
      evidenceRefs: ev,
    });
  }

  // ── CSS: design tokens and breakpoints ─────────────────────────────────────────────────────
  const css: { text: string; ev: string }[] = [];
  if (home?.facts.inlineCss) css.push({ text: home.facts.inlineCss, ev: home.evidence });
  let read = 0;
  for (const url of sheets.keys()) {
    if (read++ >= MAX_STYLESHEETS) {
      b.loss({
        sourceRef: url,
        targetRef: null,
        category: "presentation",
        status: "unmapped",
        reason: `Quá ${MAX_STYLESHEETS} tệp CSS; tệp này chưa được đọc`,
        impact: "low",
      });
      continue;
    }
    try {
      const r = await get(url);
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      css.push({ text: r.body.toString("utf8"), ev: evidenceOf(r, normalizePath(url)) });
    } catch (e) {
      failure(url, e, "presentation");
    }
  }
  const tokens: DesignTokens = ir.presentation.designTokens;
  for (const { text, ev } of css) {
    const c = readCss(text);
    if (c.failed)
      b.loss({
        sourceRef: "css",
        targetRef: null,
        category: "presentation",
        status: "unsupported",
        reason: "Có CSS sai cú pháp, không đọc được",
        impact: "low",
        evidenceRefs: [ev],
      });
    for (const [g, values] of Object.entries(c.tokens) as [
      keyof DesignTokens,
      Record<string, { value: string; source: "observed" }>,
    ][])
      for (const [name, t] of Object.entries(values))
        (tokens[g] ??= {})[name] ??= { ...t, evidenceRefs: [ev] };
    for (const m of c.media) {
      const id = canonicalId("responsive-rule", m);
      if (!ir.presentation.responsiveRules.some((r) => r.id === id))
        ir.presentation.responsiveRules.push({
          id,
          condition: m,
          effect: "CSS có quy tắc riêng ở điều kiện này",
          observation: "partially_observed",
          evidenceRefs: [ev],
        });
    }
  }

  if (products.length) {
    ir.extensions["webos.commerce"] = {
      version: "1.0.0",
      availability: "present",
      schemaRef: "webos.commerce/1.0.0",
      requiredCapabilities: ["catalog"],
      dependencies: [],
      compatibility: ">=1.0.0 <2.0.0",
      data: { productRefs: [...products].sort() },
    };
    b.loss({
      sourceRef: "commerce",
      targetRef: null,
      category: "extensions",
      status: "requires_human_review",
      reason: "Thấy sản phẩm, không thấy giỏ hàng, đơn hàng, tồn kho, thuế và thanh toán",
      impact: "high",
    });
  }
  // The invariant behind "no silent data loss" (§17.4): every URL that was ever queued ends up as a
  // route, a redirect, a document or a loss. Anything else is a bug here, and must be visible.
  const accounted = new Set([
    ...ir.structure.routes.map((r) => r.path),
    ...ir.seo.redirects.map((r) => r.sourcePath),
    ...documents.keys(),
    ...ir.provenance.losses.map((l) => l.sourceRef),
  ]);
  for (const path of seen)
    if (!accounted.has(path))
      b.loss({
        sourceRef: path,
        targetRef: null,
        category: "structure",
        status: "requires_human_review",
        reason: "URL đã thấy nhưng không có kết quả đọc nào",
        impact: "high",
      });
  if (!ir.provenance.evidence.length) throw new Error(`Không đọc được ${input.url}`);
  return b.finish(PUBLIC_CRAWL.coverage);
}
