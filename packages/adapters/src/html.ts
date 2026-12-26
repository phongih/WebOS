/*
 * Reads one HTML document into neutral facts. No canonical decisions here: the adapters decide what
 * the facts mean, and record how sure they are. Page text is untrusted data; nothing in it is executed
 * or obeyed (§22).
 */
import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";
import iconv from "iconv-lite";

export interface MenuItem {
  label: string;
  href: string | null;
  children: MenuItem[];
}
export interface FormFact {
  name: string;
  method: "get" | "post" | "script" | "unknown";
  action: string | null;
  fields: { name: string; label?: string; type: string; required: boolean; options?: string[] }[];
}
export interface ComponentFact {
  type: string;
  name: string;
  confidence: number;
  properties: Record<string, string | number | boolean | null>;
  images: string[];
}
export interface HtmlFacts {
  title: string;
  h1: string | null;
  lang: string | null;
  canonical: string | null;
  description: string | null;
  robots: string | null;
  generator: string | null;
  siteName: string | null;
  openGraph: Record<string, string>;
  alternates: { locale: string; url: string }[];
  jsonLd: { types: string[]; data: unknown }[];
  brokenJsonLd: number;
  links: string[];
  menus: { label: string | null; items: MenuItem[] }[];
  regions: string[];
  components: ComponentFact[];
  unsupported: { tag: string; detail: string }[];
  images: { url: string; alt: string | null; width?: number; height?: number }[];
  forms: FormFact[];
  external: { url: string; via: "script" | "iframe" | "stylesheet" }[];
  stylesheets: string[];
  inlineCss: string;
  mainHtml: string;
  publishedAt: string | null;
  isArticle: boolean;
  scriptCount: number;
  textLength: number;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const DOC = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|csv|zip|rar)$/i;
export const isDocument = (path: string): boolean => DOC.test(path);

/** Charset from the header, a BOM or the first bytes; legacy websites are often not UTF-8. */
export function decodeHtml(body: Buffer, contentType = ""): string {
  const head = body.subarray(0, 2048).toString("latin1");
  const cs =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(head)?.[1] ??
    "utf-8";
  return iconv.decode(body, iconv.encodingExists(cs) ? cs : "utf-8");
}

export function readHtml(html: string, baseUrl: string): HtmlFacts {
  const $ = cheerio.load(html);
  let base = baseUrl;
  const abs = (h: string | undefined): string | null => {
    if (!h || /^\s*(#|javascript:|mailto:|tel:|data:|blob:)/i.test(h)) return null;
    try {
      return new URL(h.trim(), base).href;
    } catch {
      return null;
    }
  };
  base = abs($("base[href]").attr("href")) ?? baseUrl;
  const meta = (n: string) => squash($(`meta[name="${n}" i]`).attr("content") ?? "") || null;

  const openGraph: Record<string, string> = {};
  $('meta[property^="og:"], meta[property^="article:"]').each((_, e) => {
    const p = $(e).attr("property")!;
    openGraph[p] ??= squash($(e).attr("content") ?? "");
  });

  const jsonLd: HtmlFacts["jsonLd"] = [];
  let brokenJsonLd = 0;
  $('script[type="application/ld+json"]').each((_, e) => {
    try {
      const data = JSON.parse($(e).text()) as Record<string, unknown> | unknown[];
      const nodes = Array.isArray(data)
        ? data
        : Array.isArray(data["@graph"])
          ? data["@graph"]
          : [data];
      jsonLd.push({
        types: [
          ...new Set(
            nodes.flatMap((n) => (n as Record<string, unknown>)?.["@type"] ?? []).map(String),
          ),
        ],
        data,
      });
    } catch {
      brokenJsonLd++;
    }
  });

  const listItems = (ul: cheerio.Cheerio<Element>): MenuItem[] =>
    ul
      .children("li")
      .toArray()
      .map((li): MenuItem => {
        const sub = $(li).find("ul, ol").first();
        const own = $(li).clone();
        own.find("ul, ol, button, svg, .screen-reader-text").remove();
        const a = $(li).find("a[href]").not(sub.find("a")).first();
        return {
          label: squash(own.text()),
          href: abs(a.attr("href")),
          children: sub.length ? listItems(sub as cheerio.Cheerio<Element>) : [],
        };
      })
      .filter((i) => i.label);
  const menus: HtmlFacts["menus"] = [];
  $('nav, [role="navigation"]').each((_, n) => {
    if ($(n).parents('nav, [role="navigation"]').length) return;
    const label = squash($(n).attr("aria-label") ?? "") || null;
    const list = $(n).find("ul, ol").first() as cheerio.Cheerio<Element>;
    const items = list.length
      ? listItems(list)
      : $(n)
          .find("a[href]")
          .toArray()
          .map((a) => ({ label: squash($(a).text()), href: abs($(a).attr("href")), children: [] }))
          .filter((i) => i.label);
    if (items.length) menus.push({ label, items });
  });

  const regions = (
    [
      ["header", 'body > header, body > * > header, [role="banner"]'],
      ["navigation", 'nav, [role="navigation"]'],
      ["main", 'main, [role="main"]'],
      ["aside", 'aside, [role="complementary"]'],
      ["footer", 'body > footer, body > * > footer, [role="contentinfo"]'],
    ] as const
  )
    .filter(([, sel]) => $(sel).length)
    .map(([r]) => r as string);

  const imgs = (e: cheerio.Cheerio<AnyNode>) =>
    e
      .find("img[src]")
      .toArray()
      .map((i) => abs($(i).attr("src")))
      .filter((u): u is string => !!u);
  const components: ComponentFact[] = [];
  const add = (
    type: string,
    name: string,
    confidence: number,
    e: cheerio.Cheerio<AnyNode>,
    properties: ComponentFact["properties"] = {},
  ) => components.push({ type, name, confidence, properties, images: imgs(e) });
  if (regions.includes("header"))
    add("header", "Header", 0.95, $('body > header, body > * > header, [role="banner"]').first());
  $('[class*="hero" i], [class*="banner" i]:not([role="banner"])').each((_, e) => {
    if (components.some((c) => c.type === "hero")) return;
    const h = squash($(e).find("h1, h2").first().text());
    if (h) add("hero", "Hero", 0.85, $(e), { heading: h });
  });
  if ($('form[role="search"], input[type="search"]').length)
    add("search_interface", "Search", 0.95, $('form[role="search"]').first());
  $('[class*="gallery" i]').each((_, e) => {
    const n = $(e).find("img").length;
    if (n >= 2 && !$(e).parents('[class*="gallery" i]').length)
      add("image_gallery", "Image gallery", 0.8, $(e), { images: n });
  });
  const articles = $("main article, body article").length;
  if (articles >= 2)
    add("article_list", "Article list", 0.8, $("main article").first(), { items: articles });
  const cards = $('[class~="card" i], [class~="product" i]').length;
  if (cards >= 2)
    add("card", "Card", 0.75, $('[class~="card" i], [class~="product" i]').first(), {
      items: cards,
    });
  $('[class*="cta" i], [class*="call-to-action" i]').each((i, e) => {
    if (i < 3)
      add("call_to_action", "Call to action", 0.7, $(e), {
        text: squash($(e).text()).slice(0, 200),
      });
  });
  if (regions.includes("footer"))
    add(
      "footer",
      "Footer",
      0.95,
      $('body > footer, body > * > footer, [role="contentinfo"]').first(),
    );

  // Things a static read can see but not understand: recorded, never dropped (§3.2).
  const unsupported: HtmlFacts["unsupported"] = [];
  $("canvas, object, embed, applet, frame, marquee").each((_, e) => {
    unsupported.push({
      tag: e.tagName,
      detail: $(e).attr("src") ?? $(e).attr("data") ?? $(e).attr("id") ?? "",
    });
  });
  const custom = new Set<string>();
  $("*").each((_, e) => {
    if (e.type === "tag" && e.tagName.includes("-") && !$(e).closest("svg").length)
      custom.add(e.tagName);
  });
  for (const tag of custom) unsupported.push({ tag, detail: "custom element" });

  const forms: FormFact[] = $("form")
    .toArray()
    .map((f): FormFact => {
      const fields = new Map<string, FormFact["fields"][number]>();
      $(f)
        .find("input, select, textarea")
        .each((_, el) => {
          const type =
            el.tagName === "input" ? ($(el).attr("type") ?? "text").toLowerCase() : el.tagName;
          const name = $(el).attr("name") ?? $(el).attr("id") ?? "";
          if (!name || ["hidden", "submit", "button", "image", "reset"].includes(type)) return;
          const id = $(el).attr("id");
          const byFor = id ? $("label").filter((_, l) => $(l).attr("for") === id) : $();
          // The label's own words: not the options or the text of a control nested inside it.
          const holder = (byFor.length ? byFor.first() : $(el).closest("label")).clone();
          holder.find("select, textarea, button, datalist").remove();
          const label = squash(holder.text()) || $(el).attr("placeholder") || "";
          const required =
            $(el).attr("required") !== undefined || $(el).attr("aria-required") === "true";
          const options =
            type === "select"
              ? $(el)
                  .find("option")
                  .toArray()
                  .map((o) => squash($(o).text()))
                  .filter(Boolean)
              : type === "radio" || type === "checkbox"
                ? [$(el).attr("value") ?? "on"]
                : undefined;
          const same = fields.get(name);
          if (same) {
            same.options = [...(same.options ?? []), ...(options ?? [])];
            same.required ||= required;
          } else
            fields.set(name, {
              name,
              type,
              required,
              ...(label ? { label } : {}),
              ...(options ? { options } : {}),
            });
        });
      const method = ($(f).attr("method") ?? "").toLowerCase();
      const action = $(f).attr("action");
      return {
        name:
          squash($(f).attr("aria-label") ?? $(f).attr("name") ?? $(f).attr("id") ?? "") ||
          ($(f).attr("role") === "search" ? "Search" : "Form"),
        method: action === undefined && !method ? "unknown" : method === "post" ? "post" : "get",
        action: abs(action),
        fields: [...fields.values()],
      };
    })
    .filter((f) => f.fields.length);

  const origin = new URL(baseUrl).origin;
  const external: HtmlFacts["external"] = [];
  const third = (sel: string, attr: string, via: HtmlFacts["external"][number]["via"]) =>
    $(sel).each((_, e) => {
      const u = abs($(e).attr(attr));
      if (u && new URL(u).origin !== origin) external.push({ url: u, via });
    });
  third("script[src]", "src", "script");
  third("iframe[src]", "src", "iframe");
  third('link[rel~="stylesheet"][href]', "href", "stylesheet");

  const main = $('main, [role="main"]').first();
  const root = (main.length ? main : $("body")).clone();
  root.find("script, style, noscript, template").remove();
  // Hidden inputs and prefilled values carry CSRF tokens and session data, never content.
  root.find('input[type="hidden" i]').remove();
  root.find("input:not([type=radio]):not([type=checkbox])").removeAttr("value");
  root.find("*").each((_, e) => {
    if (e.type === "tag")
      for (const a of Object.keys(e.attribs)) if (/^on|^srcdoc$/i.test(a)) $(e).removeAttr(a);
  });
  const ldTypes = jsonLd.flatMap((j) => j.types);
  // An article page has its own heading inside the article; an archive that happens to list a single
  // article does not. The date belongs to the article only.
  const isArticle =
    openGraph["og:type"] === "article" ||
    ldTypes.some((t) => /^(Article|NewsArticle|BlogPosting)$/.test(t)) ||
    ($("article").length === 1 &&
      $("article h1").length === 1 &&
      $("article time[datetime]").length > 0);
  const publishedAt = isArticle
    ? (openGraph["article:published_time"] ??
      $("article time[datetime]").first().attr("datetime") ??
      null)
    : null;
  const size = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
  return {
    title: squash($("head > title").first().text()),
    h1: squash($("h1").first().text()) || null,
    lang: squash($("html").attr("lang") ?? "") || null,
    canonical: abs($('link[rel="canonical"]').attr("href")),
    description: meta("description"),
    robots: meta("robots"),
    generator: meta("generator"),
    siteName: openGraph["og:site_name"] ?? null,
    openGraph,
    alternates: $('link[rel="alternate"][hreflang]')
      .toArray()
      .flatMap((e) => {
        const url = abs($(e).attr("href"));
        return url ? [{ locale: $(e).attr("hreflang")!, url }] : [];
      }),
    jsonLd,
    brokenJsonLd,
    links: [
      ...new Set(
        $("a[href], area[href], iframe[src], frame[src]")
          .toArray()
          .map((e) => abs($(e).attr("href") ?? $(e).attr("src")))
          .filter((u): u is string => !!u),
      ),
    ],
    menus,
    regions,
    components,
    unsupported,
    images: $("img[src]")
      .toArray()
      .flatMap((e) => {
        const url = abs($(e).attr("src"));
        const [width, height] = [size($(e).attr("width")), size($(e).attr("height"))];
        return url
          ? [{ url, alt: $(e).attr("alt") ?? null, ...(width && height ? { width, height } : {}) }]
          : [];
      }),
    forms,
    external,
    stylesheets: $('link[rel~="stylesheet"][href]')
      .toArray()
      .map((e) => abs($(e).attr("href")))
      .filter((u): u is string => !!u),
    inlineCss: $("style")
      .toArray()
      .map((e) => $(e).text())
      .join("\n"),
    mainHtml: squash(root.html() ?? ""),
    publishedAt,
    isArticle,
    scriptCount: $("script").length,
    textLength: squash($("body").text()).length,
  };
}
