import postcss, { type Root, type Rule } from "postcss";
import type { DesignTokens, Token } from "@webos/ir";

/** Design tokens a stylesheet declares itself (custom properties) or visibly uses (body rules, media queries). */
export function readCss(css: string): { tokens: DesignTokens; media: string[]; failed: boolean } {
  const tokens: DesignTokens = {};
  const media = new Set<string>();
  const put = (g: keyof DesignTokens, name: string, value: string) => {
    const group = (tokens[g] ??= {}) as Record<string, Token>;
    group[name] ??= { value, source: "observed" };
  };
  let root: Root;
  try {
    root = postcss.parse(css);
  } catch {
    return { tokens, media: [], failed: true };
  }
  root.walkDecls((d) => {
    const v = d.value.trim();
    const rule = d.parent?.type === "rule" ? (d.parent as Rule).selector : "";
    if (d.prop.startsWith("--") && /(^|,)\s*(:root|body|html)\s*(,|$)/.test(rule)) {
      const name = d.prop.slice(2);
      if (/^(#[0-9a-f]{3,8}|(rgb|hsl|oklch|oklab|lab|lch)a?\(.+\))$/i.test(v))
        put("colors", name, v);
      else if (/font-family|font(?!.*(size|weight))/.test(name) && !/^var\(/.test(v))
        put("typography", name, v);
      else if (/font.*size/.test(name)) put("typography", name, v);
      else if (/radius/.test(name)) put("radius", name, v);
      else if (/shadow/.test(name)) put("shadows", name, v);
      else if (/spacing|gap|space/.test(name)) put("spacing", name, v);
      else if (/(content|wide|container|max).*(size|width)/.test(name))
        put("containerWidths", name, v);
    } else if (/(^|,)\s*body\s*(,|$)/.test(rule) && !/^var\(/.test(v)) {
      if (d.prop === "font-family") put("typography", "body-font", v);
      if (d.prop === "color") put("colors", "body-text", v);
      if (d.prop === "background-color") put("colors", "body-background", v);
    }
  });
  root.walkAtRules("media", (r) => {
    const p = r.params.replace(/\s+/g, " ").trim();
    if (!/(min|max)-width|width\s*[<>]/.test(p)) return;
    media.add(p);
    for (const m of p.matchAll(/(\d+(?:\.\d+)?)(px|em|rem)/g))
      put("breakpoints", `${m[1]!.replace(".", "_")}${m[2]}`, m[0]);
  });
  return { tokens, media: [...media].sort(), failed: false };
}
