/* Mapping steps both adapters share, so one fact always becomes the same canonical entity. */
import {
  canonicalId,
  normalizePath,
  type Asset,
  type Form,
  type IRBuilder,
  type Integration,
  type SourceRef,
} from "@webos/ir";
import { isDocument, type FormFact, type HtmlFacts } from "./html.js";
import { knownProvider } from "./integrations.js";

const AUDIO = /\.(mp3|ogg|wav|m4a)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
const push = <T>(xs: T[], x: T) => void (xs.includes(x) || xs.push(x));

export const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** hreflang / lang / WordPress locale → the canonical spelling; `und` when nothing usable was said. */
export function locale(raw: string | null | undefined): string {
  const m = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?$/i.exec(raw?.trim() ?? "");
  if (!m) return "und";
  const script = m[2] ? `-${m[2][0]!.toUpperCase()}${m[2].slice(1).toLowerCase()}` : "";
  return m[1]!.toLowerCase() + script + (m[3] ? `-${m[3].toUpperCase()}` : "");
}

export class Mapper {
  constructor(
    readonly b: IRBuilder,
    readonly origin: string,
  ) {}

  /** Assets are keyed by path on their own site, by full URL elsewhere. */
  assetKey(url: string): string {
    return new URL(url).origin === this.origin ? normalizePath(url) : url;
  }
  asset(
    url: string,
    evidenceRefs: string[],
    extra: Partial<
      Pick<Asset, "mimeType" | "sizeBytes" | "dimensions" | "metadata" | "sourceRefs" | "assetType">
    > = {},
  ): Asset {
    const u = new URL(url);
    const id = canonicalId("asset", this.assetKey(url), u.pathname.split("/").pop() || "file");
    const type =
      extra.assetType ??
      (isDocument(u.pathname)
        ? "document"
        : AUDIO.test(u.pathname)
          ? "audio"
          : VIDEO.test(u.pathname)
            ? "video"
            : "image");
    const list = this.b.ir.assets[type === "document" || type === "other" ? "documents" : "media"];
    let a = list.find((x) => x.id === id);
    if (!a) {
      a = {
        id,
        assetType: type,
        filename: safeDecode(u.pathname.split("/").pop() || "file"),
        sourceLocation: { uri: url },
        acquisition: { status: "not_acquired", reason: "Mới thấy địa chỉ; tệp chưa được tải về" },
        evidenceRefs: [],
      };
      list.push(a);
    }
    for (const e of evidenceRefs) push(a.evidenceRefs!, e);
    const { metadata, ...rest } = extra;
    Object.assign(a, rest);
    if (metadata) a.metadata = { ...a.metadata, ...metadata };
    return a;
  }
  relateAsset(assetId: string, entityId: string, role: string, evidenceRefs: string[]): void {
    const id = canonicalId("asset-relationship", `${assetId} ${entityId} ${role}`, "");
    const list = this.b.ir.assets.assetRelationships;
    if (!list.some((r) => r.id === id)) list.push({ id, assetId, entityId, role, evidenceRefs });
  }

  form(f: FormFact, pageId: string | null, pageKey: string, evidence: string): Form {
    const dest = f.action
      ? new URL(f.action).origin === this.origin
        ? normalizePath(f.action)
        : f.action.split(/[?#]/)[0]!
      : null;
    // A form that posts back to its own page is a different form on each page; others are shared.
    const shape = f.fields.map((x) => `${x.name}:${x.type}`).join(",");
    const key = `${dest ?? pageKey} ${shape}`;
    const id = canonicalId("form", key, f.name);
    let form = this.b.ir.behavior.forms.find((x) => x.id === id);
    if (!form) {
      const types = f.fields.map((x) => x.type);
      const names = f.fields
        .map((x) => `${x.name} ${x.label ?? ""}`)
        .join(" ")
        .toLowerCase();
      const purpose = types.includes("password")
        ? types.length > 1
          ? "login"
          : "protected_content"
        : f.fields.length === 1 &&
            (types[0] === "search" || /^(s|q|query|search)$/.test(f.fields[0]!.name))
          ? "search"
          : types.includes("textarea") && /comment|bình luận/.test(names)
            ? "comment"
            : types.includes("textarea") && /mail|phone|điện thoại/.test(names)
              ? "contact"
              : types.length === 1 && types[0] === "email"
                ? "newsletter"
                : "unknown";
      form = {
        id,
        name: f.name,
        purpose,
        pageRefs: [],
        fields: f.fields.map((x) => ({
          id: canonicalId("field", `${id} ${x.name}`, x.name),
          name: x.name,
          ...(x.label ? { label: x.label } : {}),
          fieldType: x.type,
          required: x.required,
          ...(x.options?.length ? { options: x.options } : {}),
        })),
        submission: { method: f.method, destination: dest },
        availability: "present",
        observation: "partially_observed",
        evidenceRefs: [evidence],
      };
      this.b.ir.behavior.forms.push(form);
      if (purpose !== "unknown")
        this.b.interpret({
          entityRef: id,
          interpretationType: "form_purpose",
          result: purpose,
          confidence: purpose === "login" || purpose === "search" ? 0.95 : 0.8,
          evidenceRefs: [evidence],
        });
      if (purpose !== "search")
        this.b.loss({
          sourceRef: `form ${dest ?? pageKey}`,
          targetRef: id,
          category: "behavior",
          status: "requires_human_review",
          reason: `Biểu mẫu “${f.name}”: thấy các trường, không thấy phần xử lý phía máy chủ (gửi đi đâu, ai nhận)`,
          impact: "high",
          evidenceRefs: [evidence],
        });
      if (purpose === "login" && !this.b.ir.identity.permissionModels.length)
        this.b.ir.identity.permissionModels.push({
          id: canonicalId("permission-model", "form-login", "login"),
          name: "Đăng nhập bằng mật khẩu",
          authentication: "password_form",
          observation: "partially_observed",
          evidenceRefs: [evidence],
        });
    }
    if (pageId) push(form.pageRefs!, pageId);
    return form;
  }

  external(x: HtmlFacts["external"][number], pageId: string | null, evidence: string): void {
    const u = new URL(x.url);
    const known = knownProvider(u);
    const provider = known?.provider ?? u.hostname;
    const id = canonicalId("integration", `${known?.type ?? "unknown"} ${provider}`, provider);
    const list = this.b.ir.integrations.services;
    let i = list.find((s) => s.id === id);
    if (!i) {
      i = {
        id,
        integrationType: known?.type ?? "unknown",
        provider,
        providerBasis: known ? "observed" : "unknown",
        purpose: known?.purpose ?? "unknown",
        connection: {
          type: x.via === "iframe" ? "embed" : `client_side_${x.via}`,
          endpoint: u.origin + u.pathname, // the query often carries account ids or keys
          credentialStatus: "not_collected",
        },
        pageRefs: [],
        observation: "partially_observed",
        evidenceRefs: [evidence],
      } satisfies Integration;
      list.push(i);
      this.b.loss(
        known
          ? {
              sourceRef: u.hostname,
              targetRef: id,
              category: "integrations",
              status: "partially_mapped",
              reason: `${provider}: thấy mã nhúng, không thấy cấu hình và tài khoản phía dịch vụ`,
              impact: known.type === "payment" || known.type === "crm" ? "high" : "medium",
              evidenceRefs: [evidence],
            }
          : {
              sourceRef: u.hostname,
              targetRef: id,
              category: "integrations",
              status: "requires_human_review",
              reason: `Chưa nhận ra dịch vụ ở ${u.hostname}`,
              impact: "medium",
              evidenceRefs: [evidence],
            },
      );
    }
    if (pageId) push(i.pageRefs!, pageId);
  }
}
export const wpRef = (entityType: string, sourceId: string | number): SourceRef[] => [
  { adapter: "wordpress", entityType, sourceId: String(sourceId) },
];
