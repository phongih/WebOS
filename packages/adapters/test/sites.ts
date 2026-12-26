/* Fixtures A–F (§24.2): six synthetic websites with materially different structures. No real data. */
import type { Fetcher } from "../src/index.js";

type Res = string | { status?: number; type?: string; location?: string; body?: string | Buffer };
export type Site = Record<string, Res>;
export const ORIGIN = "https://site.example";
export function siteFetcher(site: Site, origin = ORIGIN): Fetcher & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async get(input) {
      const u = new URL(input);
      asked.push(u.href);
      const r = u.origin === origin ? site[u.pathname + u.search] : undefined;
      const o =
        r === undefined
          ? { status: 404, body: "<h1>Not found</h1>" }
          : typeof r === "string"
            ? { body: r }
            : r;
      return {
        url: u.href,
        status: o.status ?? 200,
        headers: {
          "content-type": o.type ?? "text/html; charset=utf-8",
          ...(o.location ? { location: o.location } : {}),
        },
        body: Buffer.isBuffer(o.body) ? o.body : Buffer.from(o.body ?? ""),
        truncated: false,
      };
    },
  };
}
const page = (
  title: string,
  main: string,
  o: { lang?: string; head?: string; nav?: string; foot?: string } = {},
) =>
  `<!doctype html><html lang="${o.lang ?? "vi"}"><head><title>${title} | Mẫu</title><link rel="stylesheet" href="/s.css">${o.head ?? ""}</head><body>
<header><a href="/">Mẫu</a>${o.nav ?? ""}</header><main><h1>${title}</h1>${main}<p>Đoạn văn mẫu đủ dài để trang này không bị coi là trang trống khi chưa chạy JavaScript. Nội dung hoàn toàn là dữ liệu giả, chỉ dùng cho kiểm thử tự động của WebOS, không nói về tổ chức nào.</p></main><footer>${o.foot ?? "© Mẫu"}</footer></body></html>`;
const CSS = `:root{--brand:#1a4b8c;--space-1:4px;--radius-card:12px;--shadow-1:0 1px 2px rgb(0 0 0 / .2)}body{font-family:Inter,sans-serif;color:#222}@media (max-width:640px){nav{display:none}}@media (min-width:1024px){main{max-width:960px}}`;

const navA = `<nav aria-label="Chính"><ul><li><a href="/">Trang chủ</a></li><li><a href="/about">Giới thiệu</a></li><li><a href="/services">Dịch vụ</a></li><li><a href="https://zalo.me/0">Zalo</a></li></ul></nav>`;
/** A — simple corporate website */
export const A: Site = {
  "/robots.txt": {
    type: "text/plain",
    body: "User-agent: *\nDisallow: /private\nSitemap: https://site.example/sitemap.xml",
  },
  "/sitemap.xml": {
    type: "application/xml",
    body: "<urlset><url><loc>https://site.example/</loc></url><url><loc>https://site.example/orphan</loc></url></urlset>",
  },
  "/s.css": { type: "text/css", body: CSS },
  "/": page(
    "Công ty Mẫu",
    `<section class="hero"><h2>Chào mừng</h2><img src="/hero.jpg" alt="Văn phòng" width="1200" height="600"></section><a href="/old">cũ</a><a href="/private/x">riêng</a>`,
    {
      nav: navA,
      head: `<meta name="description" content="Công ty mẫu"><link rel="canonical" href="https://site.example/">`,
    },
  ),
  "/about": page(
    "Giới thiệu",
    `<img src="/hero.jpg" alt="Văn phòng"><a href="/files/ho-so.pdf">Hồ sơ</a>`,
    { nav: navA },
  ),
  "/about?utm_source=x": page("Giới thiệu", ""),
  "/services": page("Dịch vụ", `<div class="card">A</div><div class="card">B</div>`, { nav: navA }),
  "/orphan": page("Trang không có trong menu", "", { nav: navA }),
  "/old": { status: 301, location: "/about" },
};
/** B — multilingual */
const alt = (vi: string, en: string) =>
  `<link rel="alternate" hreflang="vi" href="${ORIGIN}${vi}"><link rel="alternate" hreflang="en" href="${ORIGIN}${en}"><link rel="alternate" hreflang="x-default" href="${ORIGIN}${vi}">`;
const navB = (l: string) =>
  l === "vi"
    ? `<nav><ul><li><a href="/">Trang chủ</a></li><li><a href="/tin-tuc">Tin tức</a></li><li><a href="/en/">English</a></li></ul></nav>`
    : `<nav><ul><li><a href="/en/">Home</a></li><li><a href="/en/news">News</a></li><li><a href="/">Tiếng Việt</a></li></ul></nav>`;
export const B: Site = {
  "/": page("Trang chủ", "", { head: alt("/", "/en/"), nav: navB("vi") }),
  "/en/": page("Home", "", { lang: "en", head: alt("/", "/en/"), nav: navB("en") }),
  "/tin-tuc": page("Tin tức", `<a href="/chi-tieng-viet">x</a>`, {
    head: alt("/tin-tuc", "/en/news"),
    nav: navB("vi"),
  }),
  "/en/news": page("News", "", { lang: "en", head: alt("/tin-tuc", "/en/news"), nav: navB("en") }),
  "/chi-tieng-viet": page("Chỉ có tiếng Việt", "", { nav: navB("vi") }),
};
/** C — hierarchical navigation, several templates */
const navC = `<nav aria-label="Main"><ul><li><a href="/">Home</a></li><li><span>Đào tạo</span><ul><li><a href="/dao-tao/dai-hoc">Đại học</a><ul><li><a href="/dao-tao/dai-hoc/cntt">CNTT</a></li></ul></li><li><a href="/dao-tao/sau-dai-hoc">Sau đại học</a></li></ul></li><li><a href="/tin">Tin</a></li></ul></nav>`;
const art = (t: string, d: string) =>
  page(t, "", {
    nav: navC,
    head: `<meta property="og:type" content="article"><meta property="article:published_time" content="${d}">`,
  });
export const C: Site = {
  "/": page("Trường Mẫu", "", { nav: navC }),
  "/dao-tao/dai-hoc": page("Đại học", "", { nav: navC }),
  "/dao-tao/dai-hoc/cntt": page("CNTT", "", { nav: navC }),
  "/dao-tao/sau-dai-hoc": page("Sau đại học", "", { nav: navC }),
  "/tin": page(
    "Tin",
    `<article><a href="/tin/1">1</a></article><article><a href="/tin/2">2</a></article>`,
    { nav: navC },
  ),
  "/tin/1": art("Tin một", "2026-12-01T08:00:00+07:00"),
  "/tin/2": art("Tin hai", "2026-12-02T08:00:00+07:00"),
};
/** D — forms and integrations, plus things that must never be stored */
export const FAKE_AWS_KEY = "AKIA" + "ABCDEFGHIJKLMNOP";
export const D: Site = {
  "/": page(
    "Phòng khám Mẫu",
    `<a href="/lien-he">Liên hệ</a><a href="/dang-nhap">Đăng nhập</a><div id="chat"></div><p>key ${FAKE_AWS_KEY}</p>`,
    {
      head: `<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script><script src="https://widget.unknown-vendor.example/w.js?key=abc"></script><script src="https://js.stripe.com/v3/"></script>`,
    },
  ),
  "/lien-he": page(
    "Liên hệ",
    `<form id="lh" action="/send" method="post"><input type="hidden" name="csrf" value="s3cr3t-token"><label for="n">Họ tên</label><input id="n" name="name" required><input type="email" name="email" placeholder="Email" required><label><input type="radio" name="gio" value="sang">Sáng</label><label><input type="radio" name="gio" value="chieu">Chiều</label><textarea name="msg"></textarea><button>Gửi</button></form><iframe src="https://www.google.com/maps/embed?pb=1"></iframe><booking-widget></booking-widget>`,
  ),
  "/dang-nhap": page(
    "Đăng nhập",
    `<form action="/login" method="post"><input name="user"><input type="password" name="pass"></form>`,
  ),
};
/** E — commerce */
const product = (n: number) =>
  page(
    `Sản phẩm ${n}`,
    `<form action="/cart/add" method="post"><input name="qty" type="number" value="1"></form>`,
    {
      head: `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Sản phẩm ${n}","sku":"SP${n}","offers":{"@type":"Offer","price":"${n}50000","priceCurrency":"VND"}}</script>`,
    },
  );
export const E: Site = {
  "/": page(
    "Cửa hàng Mẫu",
    `<div class="product"><a href="/sp/1">1</a></div><div class="product"><a href="/sp/2">2</a></div>`,
  ),
  "/sp/1": product(1),
  "/sp/2": product(2),
};
/** F — legacy: not UTF-8, no landmarks, no lang, broken links, redirect loop, a JavaScript-only page */
export const F: Site = {
  "/": {
    type: "text/html",
    body: Buffer.from(
      `<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1258"><title>C\xf4ng ty</title></head><body bgcolor="#fff"><center><h1>C\xf4ng ty M\xe2u</h1></center><table><tr><td><a href="news.asp?id=1">Tin</a> <a href="gone.html">M\xe2t</a> <a href="err.asp">L\xf4i</a> <a href="loop.asp">Loop</a> <a href="app/">App</a></td></tr></table><marquee>Khuy\xeen m\xe3i</marquee><applet code="Menu.class"></applet>${"ch\xfa ".repeat(80)}</body></html>`,
      "latin1",
    ),
  },
  "/news.asp?id=1": `<html><title>Tin 1</title><body>${"nội dung ".repeat(40)}</body></html>`,
  "/err.asp": { status: 500, body: "Microsoft OLE DB Provider error" },
  "/loop.asp": { status: 302, location: "/loop.asp" },
  "/app/": `<html lang="vi"><title>App</title><body><div id="root"></div><script src="/b.js"></script></body></html>`,
};
