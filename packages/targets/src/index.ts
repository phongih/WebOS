/*
 * Target side of the contract (§20, ADR-006). B0 stops at `assessCompatibility`: it reads an IR and
 * says what an architecture can take, what needs a decision and what it cannot do. Planning and
 * building need an approved migration contract (ADR-007) and are deliberately not implemented.
 */
import type { CanonicalWebsiteIR, Loss } from "@webos/ir";

export type Capability =
  | "static_pages"
  | "structured_content"
  | "content_editing"
  | "media"
  | "redirects"
  | "form_handling"
  | "search"
  | "authentication"
  | "third_party_embeds"
  | "multilingual"
  | "catalog"
  | "cart_and_payment"
  | "server_workflows";
export interface TargetArchitectureProfile {
  id: string;
  name: string;
  provides: Partial<Record<Capability, string>>;
}
export interface CapabilityAssessment {
  capability: Capability;
  count: number;
  verdict: "supported" | "needs_decision" | "not_supported";
  note: string;
}
export interface TargetCompatibilityResult {
  profile: string;
  capabilities: CapabilityAssessment[];
  /** High-impact losses in the source document: they block any plan, whatever the target. */
  openLosses: Pick<Loss, "id" | "reason" | "category">[];
  readyForContract: boolean;
}

export const TARGET_PROFILES: TargetArchitectureProfile[] = [
  {
    id: "component-app",
    name: "Next.js + headless CMS",
    provides: {
      static_pages: "Trang dựng sẵn hoặc dựng phía máy chủ",
      structured_content: "Headless CMS",
      content_editing: "Headless CMS",
      media: "Kho tệp của CMS",
      redirects: "Bảng chuyển hướng của ứng dụng",
      form_handling: "Route phía máy chủ",
      third_party_embeds: "Nạp có kiểm soát",
      multilingual: "Định tuyến theo ngôn ngữ",
      search: "Chỉ mục tìm kiếm",
      authentication: "Nhà cung cấp định danh ngoài",
      server_workflows: "Dịch vụ phía máy chủ",
    },
  },
  {
    id: "static-export",
    name: "HTML tĩnh trên CDN",
    provides: {
      static_pages: "Tệp HTML",
      structured_content: "Đóng băng thành HTML",
      media: "Tệp tĩnh",
      redirects: "Quy tắc của CDN",
      third_party_embeds: "Giữ mã nhúng",
      multilingual: "Thư mục theo ngôn ngữ",
    },
  },
];

export function assessCompatibility(
  ir: CanonicalWebsiteIR,
  p: TargetArchitectureProfile,
): TargetCompatibilityResult {
  const forms = ir.behavior.forms;
  const by = (purpose: string) => forms.filter((f) => f.purpose === purpose).length;
  const needs: [Capability, number][] = [
    ["static_pages", ir.structure.pages.length],
    ["structured_content", ir.content.entries.length],
    ["media", ir.assets.media.length + ir.assets.documents.length],
    ["redirects", ir.seo.redirects.length],
    ["form_handling", forms.length - by("search") - by("login")],
    ["search", by("search")],
    ["authentication", ir.identity.permissionModels.length],
    ["third_party_embeds", ir.integrations.services.length],
    ["multilingual", ir.site.locales.length > 1 ? ir.site.locales.length : 0],
    ["catalog", ir.extensions["webos.commerce"] ? 1 : 0],
    ["cart_and_payment", ir.extensions["webos.commerce"] ? 1 : 0],
    ["server_workflows", ir.behavior.workflows.length],
  ];
  const doubtful = new Map(
    ir.provenance.losses
      .filter((l) => l.impact === "high" && l.targetRef)
      .map((l) => [l.targetRef, l]),
  );
  const capabilities = needs
    .filter(([, n]) => n > 0)
    .map(([capability, count]): CapabilityAssessment => {
      const how = p.provides[capability];
      if (!how)
        return {
          capability,
          count,
          verdict: "not_supported",
          note: `${p.name} không có khả năng này`,
        };
      const open = capability === "form_handling" && forms.some((f) => doubtful.has(f.id));
      return open
        ? {
            capability,
            count,
            verdict: "needs_decision",
            note: `${how}; chưa biết biểu mẫu gốc gửi dữ liệu đi đâu`,
          }
        : { capability, count, verdict: "supported", note: how };
    });
  const openLosses = ir.provenance.losses
    .filter((l) => l.impact === "high")
    .map(({ id, reason, category }) => ({ id, reason, category }));
  return {
    profile: p.id,
    capabilities,
    openLosses,
    readyForContract: !openLosses.length && capabilities.every((c) => c.verdict === "supported"),
  };
}

/** An approved contract is the only thing that may start a build (§26, ADR-007). None exists in B0. */
export interface MigrationContract {
  id: string;
  snapshotId: string;
  profileId: string;
  approvedBy: string;
  approvedAt: string;
}
