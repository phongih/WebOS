/* WordPress reference adapter over the REST API (profile source_api). Read-only; no personal data. */
import {
  canonicalId,
  IRBuilder,
  normalizePath,
  validateIR,
  type CanonicalWebsiteIR,
  type FieldValue,
  type NavigationItem,
  type PublishStatus,
} from "@webos/ir";
import { randomUUID } from "node:crypto";
import type { ProfileDeclaration, SourceAdapter, SourceInspectionResult } from "./contract.js";
import { decodeHtml, readHtml } from "./html.js";
import { locale, Mapper, safeDecode, wpRef } from "./mapper.js";
import type { FetchResult, Fetcher } from "./net.js";

const NAME = "wordpress";
const VERSION = "0.1.0";
const unknown = (reason: string) => ({ availability: "unknown" as const, reason });
const unsupported = (reason: string) => ({ availability: "unsupported" as const, reason });
const absent = (reason: string) => ({ availability: "absent" as const, reason });

export const WP_SOURCE_API: ProfileDeclaration = {
  profile: "source_api",
  can: [
    "Trang, bài viết và loại nội dung tuỳ biến có mở REST",
    "Chuyên mục, thẻ và cây phân cấp",
    "Thư viện tệp",
    "Menu và bản nháp (khi có application password)",
  ],
  cannot: [
    "Loại nội dung không mở REST",
    "Giao diện sau khi dựng trang",
    "Bảng riêng của plugin",
    "Chuyển hướng",
    "Người dùng (không thu thập theo chính sách)",
  ],
  coverage: {
    structure: {
      pages: unknown("REST API không trả về trang nào"),
      routes: unknown("REST API không trả về liên kết nào"),
      navigation: unknown("Menu chỉ đọc được khi có application password"),
      templates: unknown(
        "Không trang nào khai báo khuôn riêng; khuôn của giao diện cần quyền quản trị",
      ),
    },
    content: {
      types: absent("REST API không khai báo loại nội dung nào"),
      entries: unknown("REST API không trả về nội dung nào"),
      taxonomies: absent("REST API khai báo các phân loại nhưng không có mục nào"),
      relationships: unknown("REST API không khai báo quan hệ nào giữa các nội dung"),
    },
    presentation: {
      designTokens: unknown("REST API công khai không trả về thiết lập giao diện"),
      components: unknown("REST API trả về nội dung, không trả về trang đã dựng"),
      layouts: unknown("REST API trả về nội dung, không trả về trang đã dựng"),
      responsiveRules: unknown("REST API không cho biết hành vi theo màn hình"),
    },
    assets: {
      media: unknown("Thư viện tệp trống hoặc không mở qua REST"),
      documents: unknown("Không có tài liệu trong thư viện tệp đã đọc"),
      assetRelationships: unknown("Không có tệp nào gắn với nội dung"),
    },
    behavior: {
      interactions: unsupported("REST API không mô tả tương tác"),
      forms: unknown(
        "Không thấy biểu mẫu trong nội dung; biểu mẫu của plugin có thể nằm ngoài nội dung",
      ),
      workflows: unknown("REST API lõi không mô tả quy trình"),
      businessRules: unknown("REST API lõi không mô tả quy tắc nghiệp vụ"),
    },
    identity: {
      userProfiles: unknown("Có hệ thống người dùng, nhưng không thu thập theo chính sách"),
      roles: unknown("Vai trò cần quyền quản trị để đọc"),
      permissionModels: unknown("REST API không cho biết cách xác thực"),
    },
    integrations: {
      services: unknown(
        "Không thấy dịch vụ nhúng trong nội dung; mã nhúng của giao diện không nằm trong REST",
      ),
      apis: unknown("Không thấy namespace REST của plugin"),
      webhooks: unknown("REST API lõi không liệt kê webhook"),
      dependencies: unknown("Danh sách plugin cần quyền quản trị"),
    },
    seo: {
      metadata: unknown("WordPress lõi không trả về thẻ SEO qua REST"),
      redirects: unknown("Chuyển hướng không có trong REST API"),
      canonicalUrls: unknown("Không có liên kết nào"),
      structuredData: unknown("WordPress lõi không trả về dữ liệu có cấu trúc qua REST"),
    },
  },
};

const INTERNAL_TYPE = /^(attachment|nav_menu_item|wp_.+)$/;
const CORE_NAMESPACE =
  /^(wp\/v2|oembed\/1\.0|wp-site-health\/v1|wp-block-editor\/v1|wp-abilities\/v\d+|wp-sync\/v\d+|wp\/v2\/.*)$/;

type Rendered = { rendered: string };
interface WpItem {
  id: number;
  date_gmt: string | null;
  slug: string;
  status: string;
  link: string;
  title?: Rendered;
  content?: Rendered & { protected?: boolean };
  excerpt?: Rendered;
  parent?: number;
  featured_media?: number;
  template?: string;
  meta?: Record<string, unknown> | unknown[];
  acf?: Record<string, unknown> | unknown[];
  yoast_head_json?: {
    title?: string;
    description?: string;
    canonical?: string;
    robots?: Record<string, string>;
  };
  [k: string]: unknown;
}
interface WpTerm {
  id: number;
  name: string;
  slug: string;
  link: string;
  parent?: number;
  count: number;
}
interface WpMedia {
  id: number;
  source_url: string;
  mime_type: string;
  alt_text: string;
  title: Rendered;
  caption?: Rendered;
  media_details?: {
    width?: number;
    height?: number;
    filesize?: number;
    sizes?: Record<string, { source_url: string }>;
  };
}
interface WpMenuItem {
  id: number;
  title: Rendered;
  url: string;
  parent: number;
  menu_order: number;
}

/** `https://x/wp-json/` or, with plain permalinks, `https://x/index.php?rest_route=/`. */
function apiUrl(root: string, path: string, query: Record<string, string | number> = {}): string {
  const u = new URL(root);
  const rr = u.searchParams.get("rest_route");
  if (rr !== null) u.searchParams.set("rest_route", rr.replace(/\/$/, "") + path);
  else u.pathname = u.pathname.replace(/\/$/, "") + path;
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, String(v));
  return u.href;
}
async function findApi(
  url: string,
  fetcher: Fetcher,
): Promise<{ root: string; home: FetchResult; version: string | null } | null> {
  let home = await fetcher.get(url);
  for (let i = 0; i < 5 && home.status >= 300 && home.status < 400 && home.headers.location; i++)
    home = await fetcher.get(new URL(home.headers.location, home.url).href);
  const html = decodeHtml(home.body, home.headers["content-type"]);
  const link =
    /<([^>]+)>;\s*rel="https:\/\/api\.w\.org\/"/.exec(home.headers.link ?? "")?.[1] ??
    /<link[^>]+rel=["']https:\/\/api\.w\.org\/["'][^>]+href=["']([^"']+)["']/.exec(html)?.[1];
  if (!link) return null;
  const root = new URL(link.replace(/&amp;/g, "&"), home.url);
  if (root.origin !== new URL(home.url).origin) return null; // never follow the page's word to another host
  const version = /^WordPress ([\d.]+)/.exec(readHtml(html, home.url).generator ?? "")?.[1] ?? null;
  return { root: root.href, home, version };
}
const plain = (html: string | undefined) =>
  html ? (readHtml(`<h1>${html}</h1>`, "http://x.invalid/").h1 ?? "") : "";
const STATUS: Record<string, PublishStatus> = {
  publish: "published",
  draft: "draft",
  pending: "draft",
  future: "scheduled",
  private: "private",
};

export interface WordPressOptions {
  /** true when the fetcher carries an application password for this website (authorized extraction). */
  authorized?: boolean;
}
export function wordpressAdapter(o: WordPressOptions = {}): SourceAdapter {
  return {
    name: NAME,
    version: VERSION,
    profiles: [WP_SOURCE_API],
    async identify(input, { fetcher }) {
      const api = await findApi(input.url, fetcher);
      return api
        ? {
            detected: true,
            platform: "wordpress",
            version: api.version,
            confidence: 0.99,
            reasons: ["Trang chủ khai báo WordPress REST API"],
          }
        : {
            detected: false,
            platform: "unknown",
            version: null,
            confidence: 0,
            reasons: ["Không tìm thấy WordPress REST API"],
          };
    },
    async inspect(input, options) {
      return {
        input,
        options,
        detection: await this.identify(input, options),
        profile: WP_SOURCE_API,
      };
    },
    extract: (inspection) => extract(inspection, o.authorized ?? false),
    validate: async (ir) => validateIR(ir),
  };
}

async function extract(
  { input, options, detection }: SourceInspectionResult,
  authorized: boolean,
): Promise<CanonicalWebsiteIR> {
  const { fetcher, maxPages, signal } = options;
  const now = options.now ?? (() => new Date());
  const api = await findApi(input.url, fetcher);
  if (!api) throw new Error("Không tìm thấy WordPress REST API ở địa chỉ này");
  const origin = new URL(api.root).origin;
  const b = new IRBuilder(
    {
      snapshotId: options.snapshotId ?? randomUUID(),
      projectId: input.projectId,
      sourcePlatform: {
        type: "wordpress",
        version: detection.version,
        detectionMethod: "source_adapter",
      },
      sourceAdapter: { name: NAME, version: VERSION },
      generatedAt: now().toISOString(),
      extractionProfile: "source_api",
      documentStatus: "partial",
      startUrl: input.url,
    },
    {
      identity: { name: "", primaryLocale: "und", supportedLocales: [] },
      domains: [],
      locales: [],
      settings: { observed: {}, inferred: {} },
    },
    `${NAME}@${VERSION}`,
  );
  const { ir } = b;
  const map = new Mapper(b, origin);
  const src = b.source("wordpress_rest_api", api.root);
  let calls = 0;
  const call = async <T>(path: string, query: Record<string, string | number> = {}) => {
    const url = apiUrl(api.root, path, query);
    options.onProgress?.({ done: ++calls, queued: 0, current: path });
    const r = await fetcher.get(url, {
      accept: "application/json",
      maxBytes: 20 * 1024 * 1024,
      ...(signal ? { signal } : {}),
    });
    const shown = `${path || "/"}${Object.keys(query).length ? `?${new URLSearchParams(query as Record<string, string>)}` : ""}`;
    const ev = () =>
      b.evidence({
        key: shown,
        evidenceType: "source_api",
        sourceRef: src,
        capturedAt: now().toISOString(),
        method: "rest_get",
        description: `GET ${shown} → ${r.status}`,
        bytes: r.body,
        complete: !r.truncated,
      });
    if (r.status !== 200) return { ok: false as const, status: r.status, ev };
    try {
      return {
        ok: true as const,
        status: 200,
        ev,
        data: JSON.parse(r.body.toString("utf8")) as T,
        headers: r.headers,
      };
    } catch {
      return { ok: false as const, status: 200, ev };
    }
  };
  /** A whole collection, page by page; what is not read is recorded. */
  const all = async <T>(
    path: string,
    category: "content" | "assets" | "structure",
    query: Record<string, string | number> = {},
  ) => {
    const out: { item: T; ev: string }[] = [];
    for (let page = 1; ; page++) {
      const r = await call<T[]>(path, { per_page: 100, page, ...query });
      if (!r.ok) {
        b.loss({
          sourceRef: path,
          targetRef: null,
          category,
          status: "requires_human_review",
          reason:
            r.status === 401 || r.status === 403
              ? `REST API từ chối ${path} (HTTP ${r.status}): cần quyền`
              : `Không đọc được ${path} trang ${page} (HTTP ${r.status})`,
          impact: "high",
          evidenceRefs: [r.ev()],
        });
        return out;
      }
      const ev = r.ev();
      const total = Number(r.headers["x-wp-total"] ?? r.data.length);
      for (const item of r.data) if (out.length < maxPages) out.push({ item, ev });
      if (out.length >= maxPages && total > out.length) {
        b.loss({
          sourceRef: path,
          targetRef: null,
          category,
          status: "unmapped",
          reason: `Đã đạt giới hạn ${maxPages}; còn ${total - out.length} mục của ${path} chưa đọc`,
          impact: "high",
          evidenceRefs: [ev],
        });
        return out;
      }
      if (page >= Number(r.headers["x-wp-totalpages"] ?? 1) || !r.data.length) return out;
    }
  };

  // ── site ───────────────────────────────────────────────────────────────────────────────────
  const index = await call<{
    name: string;
    description: string;
    url: string;
    home: string;
    timezone_string: string;
    gmt_offset: string | number;
    namespaces: string[];
    authentication?: Record<string, unknown> | unknown[];
  }>("/");
  if (!index.ok) throw new Error(`WordPress REST API trả về HTTP ${index.status}`);
  const iev = index.ev();
  const site = index.data;
  const settings = authorized ? await call<{ language?: string }>("/wp/v2/settings") : null;
  // WordPress stores American English as an empty language.
  const loc = settings?.ok ? locale(settings.data.language || "en_US") : "und";
  if (settings?.ok) settings.ev();
  ir.site = {
    identity: {
      name: plain(site.name) || new URL(origin).hostname,
      ...(site.description ? { description: plain(site.description) } : {}),
      primaryLocale: loc,
      supportedLocales: [loc],
    },
    domains: [
      {
        hostname: new URL(site.home).hostname,
        protocol: new URL(site.home).protocol.slice(0, -1) as "http" | "https",
        isPrimary: true,
        ...(new URL(site.home).port ? { port: Number(new URL(site.home).port) } : {}),
      },
    ],
    locales: [{ code: loc, isDefault: true }],
    settings: {
      observed: {
        ...(site.timezone_string
          ? { timezone: site.timezone_string }
          : { utcOffset: String(site.gmt_offset) }),
      },
      inferred: {},
    },
  };
  if (loc === "und")
    b.loss({
      sourceRef: "wp/v2/settings",
      targetRef: null,
      category: "site",
      status: "requires_human_review",
      reason: "Ngôn ngữ của website cần application password để đọc qua REST",
      impact: "medium",
      evidenceRefs: [iev],
    });
  if (site.authentication && Object.keys(site.authentication).length)
    ir.identity.permissionModels.push({
      id: canonicalId("permission-model", "cms-accounts", "cms"),
      name: "Tài khoản quản trị nội dung",
      authentication: Object.keys(site.authentication).join(", "),
      observation: "partially_observed",
      evidenceRefs: [iev],
    });
  b.loss({
    sourceRef: "wp/v2/users",
    targetRef: null,
    category: "identity",
    status: "excluded_by_policy",
    reason: "Tác giả và người dùng không được thu thập (tối thiểu hoá dữ liệu cá nhân)",
    impact: "medium",
    evidenceRefs: [iev],
  });

  // ── media first: content refers to it ──────────────────────────────────────────────────────
  const mediaById = new Map<number, string>();
  const variants = new Map<string, string>();
  for (const { item: m, ev } of await all<WpMedia>("/wp/v2/media", "assets", {
    orderby: "id",
    order: "asc",
  })) {
    const d = m.media_details ?? {};
    const [major] = m.mime_type.split("/");
    const a = map.asset(m.source_url, [ev], {
      assetType: major === "image" || major === "video" || major === "audio" ? major : "document",
      mimeType: m.mime_type,
      sourceRefs: wpRef("attachment", m.id),
      ...(d.filesize ? { sizeBytes: d.filesize } : {}),
      ...(d.width && d.height ? { dimensions: { width: d.width, height: d.height } } : {}),
      metadata: {
        ...(m.alt_text ? { altText: m.alt_text } : {}),
        title: plain(m.title.rendered),
        ...(plain(m.caption?.rendered) ? { caption: plain(m.caption?.rendered) } : {}),
      },
    });
    mediaById.set(m.id, a.id);
    for (const s of [m.source_url, ...Object.values(d.sizes ?? {}).map((x) => x.source_url)])
      if (s) variants.set(map.assetKey(s), a.id);
  }

  // ── taxonomies ─────────────────────────────────────────────────────────────────────────────
  const termIds = new Map<string, string>();
  const taxes =
    await call<Record<string, { slug: string; rest_base: string; name: string; types: string[] }>>(
      "/wp/v2/taxonomies",
    );
  const taxonomies = taxes.ok
    ? Object.values(taxes.data).filter((t) => !/^(nav_menu|wp_pattern_category)$/.test(t.slug))
    : [];
  if (taxes.ok) taxes.ev();
  for (const t of taxonomies) {
    const terms = await all<WpTerm>(`/wp/v2/${t.rest_base}`, "content", {
      orderby: "id",
      order: "asc",
    });
    for (const { item } of terms)
      termIds.set(
        `${t.rest_base} ${item.id}`,
        canonicalId("taxonomy", `${t.slug} ${normalizePath(item.link)}`, `${t.slug} ${item.slug}`),
      );
    for (const { item, ev } of terms) {
      const id = termIds.get(`${t.rest_base} ${item.id}`)!;
      ir.content.taxonomies.push({
        id,
        sourceRefs: wpRef(t.slug, item.id),
        evidenceRefs: [ev],
        taxonomyType: t.slug,
        name: plain(item.name),
        slug: safeDecode(item.slug),
        parentId: (item.parent && termIds.get(`${t.rest_base} ${item.parent}`)) || null,
        locale: loc,
      });
      if (item.count > 0 && new URL(item.link).origin === origin) {
        const path = normalizePath(item.link);
        ir.structure.routes.push({
          id: canonicalId("route", path),
          path,
          locale: loc,
          targetType: "taxonomy",
          targetId: id,
          httpStatus: null,
          isCanonical: true,
          basis: "observed",
          evidenceRefs: [ev],
        });
      }
    }
  }

  // ── content types and entries ──────────────────────────────────────────────────────────────
  const typesRes =
    await call<
      Record<
        string,
        { slug: string; name: string; description: string; rest_base: string; taxonomies: string[] }
      >
    >("/wp/v2/types");
  if (!typesRes.ok)
    throw new Error(`Không đọc được danh sách loại nội dung (HTTP ${typesRes.status})`);
  const tev = typesRes.ev();
  const NEUTRAL: Record<string, string> = { post: "article", page: "page", product: "product" };
  const rawMeta: Record<string, unknown> = {};
  const publicTypes = Object.values(typesRes.data).filter((t) => !INTERNAL_TYPE.test(t.slug));
  for (const t of publicTypes) {
    const kind = NEUTRAL[t.slug] ?? t.slug.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const typeId = canonicalId("content-type", kind);
    ir.content.types.push({
      id: typeId,
      sourceRefs: wpRef("post_type", t.slug),
      evidenceRefs: [tev],
      name: plain(t.name),
      ...(t.description ? { description: t.description } : {}),
    });
    const items = await all<WpItem>(`/wp/v2/${t.rest_base}`, "content", {
      orderby: "id",
      order: "asc",
      ...(authorized ? { status: "publish,future,draft,pending,private" } : {}),
    });
    const routed = (i: WpItem) =>
      i.status === "publish" && new URL(i.link).origin === origin ? normalizePath(i.link) : null;
    const keyOf = (i: WpItem) => routed(i) ?? `unpublished ${t.slug} ${i.id}`;
    const idOf = (kind: string, i: WpItem) =>
      canonicalId(kind, keyOf(i), routed(i) === "/" ? "home" : (routed(i) ?? i.slug));
    const byId = new Map(items.map(({ item }) => [item.id, item]));
    for (const { item: i, ev } of items) {
      const path = routed(i);
      const pid = idOf("page", i);
      const cid = idOf("content", i);
      const refs = wpRef(t.slug, i.id);
      const status = STATUS[i.status] ?? "unknown";
      const title = plain(i.title?.rendered) || `(không tiêu đề ${i.id})`;
      const slug = safeDecode(i.slug);
      const f = readHtml(i.content?.rendered ?? "", path ? origin + path : origin);
      const parent = i.parent ? byId.get(i.parent) : undefined;
      if (i.parent && !parent)
        b.loss({
          sourceRef: `${t.slug} ${i.id}`,
          targetRef: pid,
          category: "structure",
          status: "requires_human_review",
          reason: `Trang cha (id ${i.parent}) không đọc được, có thể chưa công khai`,
          impact: "low",
          evidenceRefs: [ev],
        });
      let templateRef: string | null = null;
      if (i.template) {
        templateRef = canonicalId(
          "template",
          `source ${i.template}`,
          i.template.replace(/\.\w+$/, ""),
        );
        if (!ir.structure.templates.some((x) => x.id === templateRef))
          ir.structure.templates.push({
            id: templateRef,
            sourceRefs: wpRef("template", i.template),
            evidenceRefs: [ev],
            name: i.template,
            templateType: "custom",
            regions: [],
            observation: "partially_observed",
          });
      }
      ir.structure.pages.push({
        id: pid,
        sourceRefs: refs,
        evidenceRefs: [ev],
        title,
        slug,
        locale: loc,
        pageType: path === "/" ? "homepage" : kind === "page" ? "standard" : "content_detail",
        parentId: parent ? idOf("page", parent) : null,
        templateRef,
        contentRefs: [cid],
        status,
        availability: "present",
        observation: "partially_observed",
      });
      if (path) {
        ir.structure.routes.push({
          id: canonicalId("route", path, path === "/" ? "home" : path),
          path,
          locale: loc,
          targetType: "page",
          targetId: pid,
          httpStatus: null,
          isCanonical: true,
          basis: "observed",
          evidenceRefs: [ev],
        });
        ir.seo.canonicalUrls.push({
          id: canonicalId("canonical-url", path, path === "/" ? "home" : path),
          targetId: pid,
          url: i.yoast_head_json?.canonical ?? i.link,
          evidenceRefs: [ev],
        });
      }
      const fields: Record<string, FieldValue> = {};
      if (i.content?.protected)
        b.loss({
          sourceRef: `${t.slug} ${i.id}`,
          targetRef: cid,
          category: "content",
          status: "excluded_by_policy",
          reason: `“${title}” được bảo vệ bằng mật khẩu; nội dung không được đọc`,
          impact: "medium",
          evidenceRefs: [ev],
        });
      else if (i.content)
        fields.body = { type: "rich_text", value: { format: "html", content: f.mainHtml } };
      const summary = plain(i.excerpt?.rendered);
      if (summary) fields.summary = { type: "text", value: summary };
      if (i.date_gmt)
        fields.publishedAt = { type: "datetime", value: new Date(`${i.date_gmt}Z`).toISOString() };
      const assetRefs: string[] = [];
      const useAsset = (id: string, role: string) => {
        if (!assetRefs.includes(id)) assetRefs.push(id);
        map.relateAsset(id, cid, role, [ev]);
      };
      const featured = i.featured_media ? mediaById.get(i.featured_media) : undefined;
      if (featured) {
        fields.featuredImage = { type: "image_ref", value: featured };
        useAsset(featured, "featured_image");
      } else if (i.featured_media)
        b.loss({
          sourceRef: `attachment ${i.featured_media}`,
          targetRef: cid,
          category: "assets",
          status: "requires_human_review",
          reason: `Ảnh đại diện của “${title}” không có trong thư viện đọc được`,
          impact: "low",
          evidenceRefs: [ev],
        });
      for (const img of f.images)
        useAsset(
          variants.get(map.assetKey(img.url)) ??
            map.asset(img.url, [ev], img.alt ? { metadata: { altText: img.alt } } : {}).id,
          "inline_image",
        );
      for (const l of f.links) {
        const known = variants.get(map.assetKey(l));
        if (known) useAsset(known, "linked_document");
      }
      const taxonomyRefs = taxonomies.flatMap((x) =>
        ((i[x.rest_base] as number[] | undefined) ?? []).flatMap(
          (n) => termIds.get(`${x.rest_base} ${n}`) ?? [],
        ),
      );
      ir.content.entries.push({
        id: cid,
        sourceRefs: refs,
        evidenceRefs: [ev],
        typeRef: typeId,
        locale: loc,
        title,
        slug,
        status,
        fields,
        taxonomyRefs,
        relationshipRefs: [],
        assetRefs,
      });
      for (const to of taxonomyRefs)
        ir.content.relationships.push({
          id: canonicalId("relationship", `${cid} classified_as ${to}`, ""),
          relationshipType: "classified_as",
          fromId: cid,
          toId: to,
          evidenceRefs: [ev],
        });

      for (const x of f.forms) map.form(x, pid, path ?? keyOf(i), ev);
      for (const x of f.external) map.external(x, pid, ev);
      for (const u of f.unsupported)
        b.loss({
          sourceRef: `${t.slug} ${i.id} <${u.tag}>`,
          targetRef: cid,
          category: "presentation",
          status: "unsupported",
          reason: `Nội dung có thành phần <${u.tag}> không diễn giải được`,
          impact: "high",
          evidenceRefs: [ev],
        });
      for (const m of new Set(
        [...(i.content?.rendered ?? "").matchAll(/\[([a-z][a-z0-9_-]{2,})(?:\s[^\][]*)?\]/g)].map(
          (x) => x[1]!,
        ),
      ))
        b.loss({
          sourceRef: `${t.slug} ${i.id} [${m}]`,
          targetRef: cid,
          category: "content",
          status: "unsupported",
          reason: `Shortcode [${m}] còn nguyên trong nội dung (plugin đã gỡ hoặc không chạy)`,
          impact: "medium",
          evidenceRefs: [ev],
        });
      const y = i.yoast_head_json;
      if (y)
        ir.seo.metadata.push({
          id: canonicalId("seo", keyOf(i), slug),
          targetId: pid,
          ...(y.title ? { title: y.title } : {}),
          ...(y.description ? { description: y.description } : {}),
          ...(y.robots ? { robots: Object.values(y.robots).join(", ") } : {}),
          evidenceRefs: [ev],
        });
      const custom = Object.entries({
        ...(Array.isArray(i.meta) ? {} : i.meta),
        ...(Array.isArray(i.acf) ? {} : i.acf),
      }).filter(
        ([, v]) => v !== "" && v !== null && v !== false && !(Array.isArray(v) && !v.length),
      );
      if (custom.length) {
        rawMeta[cid] = Object.fromEntries(custom);
        b.loss({
          sourceRef: `${t.slug} ${i.id} meta`,
          targetRef: cid,
          category: "content",
          status: "partially_mapped",
          reason: `${custom.length} trường tuỳ biến giữ nguyên dạng gốc: ${custom.map(([k]) => k).join(", ")}`,
          impact: "medium",
          evidenceRefs: [ev],
        });
      }
    }
  }

  // ── menus (authorized only) ────────────────────────────────────────────────────────────────
  const routes = new Map(ir.structure.routes.map((r) => [r.path, r.id]));
  if (authorized) {
    const list = await all<{ id: number; name: string; slug: string; locations?: string[] }>(
      "/wp/v2/menus",
      "structure",
    );
    for (const { item: m, ev } of list) {
      const rows = (await all<WpMenuItem>("/wp/v2/menu-items", "structure", { menus: m.id }))
        .map((x) => x.item)
        .sort((x, y) => x.menu_order - y.menu_order);
      const navId = canonicalId("navigation", `menu ${m.slug}`, m.slug);
      const build = (parent: number, path: number[]): NavigationItem[] =>
        rows
          .filter((x) => x.parent === parent && !path.includes(x.id))
          .map((x) => {
            const id = canonicalId("navigation-item", `${navId} ${x.id}`, plain(x.title.rendered));
            const base = {
              id,
              label: plain(x.title.rendered),
              children: build(x.id, [...path, x.id]),
            };
            if (!x.url || x.url.startsWith("#") || !URL.canParse(x.url, origin))
              return { ...base, targetType: "none" as const, targetId: null };
            const u = new URL(x.url, origin);
            if (u.origin !== origin)
              return {
                ...base,
                targetType: "external" as const,
                targetId: null,
                externalUrl: u.href,
              };
            const p = normalizePath(u);
            let route = routes.get(p);
            if (!route) {
              route = canonicalId("route", p);
              routes.set(p, route);
              ir.structure.routes.push({
                id: route,
                path: p,
                locale: loc,
                targetType: "unknown",
                targetId: null,
                httpStatus: null,
                isCanonical: false,
                basis: "inferred",
                evidenceRefs: [ev],
              });
              b.interpret({
                entityRef: route,
                interpretationType: "route_existence",
                result: "Có trong menu nhưng không thuộc nội dung đã đọc",
                confidence: 0.8,
                evidenceRefs: [ev],
              });
            }
            return { ...base, targetType: "route" as const, targetId: route };
          });
      ir.structure.navigation.push({
        id: navId,
        sourceRefs: wpRef("nav_menu", m.id),
        evidenceRefs: [ev],
        name: plain(m.name),
        locale: loc,
        ...(m.locations?.length ? { location: m.locations.join(", ") } : {}),
        items: build(0, []),
      });
    }
  } else
    b.loss({
      sourceRef: "wp/v2/menus",
      targetRef: null,
      category: "structure",
      status: "requires_human_review",
      reason:
        "Menu cần application password để đọc qua REST; dùng trình thu thập công khai để bổ sung",
      impact: "high",
      evidenceRefs: [iev],
    });

  // ── what plugins add, and what the core API leaves out ─────────────────────────────────────
  const commerce = site.namespaces.some((n) => /^wc\//.test(n));
  if (commerce) {
    ir.extensions["webos.commerce"] = {
      version: "1.0.0",
      availability: "present",
      schemaRef: "webos.commerce/1.0.0",
      requiredCapabilities: ["catalog", "orders", "payments"],
      dependencies: [],
      compatibility: ">=1.0.0 <2.0.0",
      data: {
        productRefs: ir.content.entries
          .filter((e) => e.sourceRefs?.[0]?.entityType === "product")
          .map((e) => e.id)
          .sort(),
      },
    };
    b.loss({
      sourceRef: "wc/*",
      targetRef: null,
      category: "extensions",
      status: "requires_human_review",
      reason: "Có cửa hàng: đơn hàng, giá, tồn kho, thuế và thanh toán chưa được trích xuất",
      impact: "high",
      evidenceRefs: [iev],
    });
  }
  for (const n of site.namespaces.filter((x) => !CORE_NAMESPACE.test(x) && !/^wc[/-]/.test(x))) {
    const id = canonicalId("integration", `rest namespace ${n}`, n);
    ir.integrations.apis.push({
      id,
      sourceRefs: wpRef("rest_namespace", n),
      evidenceRefs: [iev],
      integrationType: "platform_extension_api",
      provider: n.split("/")[0]!,
      providerBasis: "observed",
      purpose: "unknown",
      connection: {
        type: "rest_api",
        endpoint: normalizePath(apiUrl(api.root, `/${n}`)),
        credentialStatus: "unknown",
      },
      observation: "partially_observed",
    });
    b.loss({
      sourceRef: n,
      targetRef: id,
      category: "integrations",
      status: "unmapped",
      reason: `Plugin “${n}” có REST API riêng, dữ liệu của nó chưa được ánh xạ`,
      impact: "medium",
      evidenceRefs: [iev],
    });
  }
  const comments = await call<unknown[]>("/wp/v2/comments", { per_page: 1, _fields: "id" });
  const nComments = comments.ok ? Number(comments.headers["x-wp-total"] ?? 0) : 0;
  if (nComments)
    b.loss({
      sourceRef: "wp/v2/comments",
      targetRef: null,
      category: "extensions",
      status: "excluded_by_policy",
      reason: `${nComments} bình luận không được thu thập (có dữ liệu cá nhân của người đọc)`,
      impact: "medium",
      evidenceRefs: [comments.ev()],
    });
  if (ir.assets.media.length + ir.assets.documents.length)
    b.loss({
      sourceRef: "wp/v2/media",
      targetRef: null,
      category: "assets",
      status: "partially_mapped",
      reason: `Đã ghi địa chỉ của ${ir.assets.media.length + ir.assets.documents.length} tệp, chưa tải tệp nào về`,
      impact: "medium",
    });
  ir.extensions["source.wordpress"] = {
    version: "1.0.0",
    availability: "present",
    data: {
      namespaces: [...site.namespaces].sort(),
      postTypes: Object.keys(typesRes.data).sort(),
      ...(Object.keys(rawMeta).length ? { entryMeta: rawMeta } : {}),
    },
  };
  return b.finish(WP_SOURCE_API.coverage);
}
