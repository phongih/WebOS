import type { Decision, Role, RunStatus } from "@webos/contracts";
import type { Availability, DomainName, Layer, Loss } from "@webos/ir";

export const ROLE: Record<Role, string> = {
  admin: "Quản trị",
  operator: "Vận hành",
  reviewer: "Duyệt",
  viewer: "Chỉ xem",
};
export const ADAPTER: Record<string, string> = {
  "generic-crawler": "Thu thập công khai",
  wordpress: "WordPress REST",
};
export const RUN: Record<RunStatus, string> = {
  running: "Đang chạy",
  succeeded: "Xong",
  failed: "Lỗi",
  cancelled: "Đã dừng",
};
export const AVAILABILITY: Record<Availability, string> = {
  present: "Có",
  absent: "Không có",
  unknown: "Chưa biết",
  not_applicable: "Không áp dụng",
  unsupported: "Chưa đọc được",
};
export const DOMAIN: Record<DomainName | "site" | "extensions", string> = {
  site: "Website",
  structure: "Cấu trúc",
  content: "Nội dung",
  presentation: "Giao diện",
  assets: "Tệp",
  behavior: "Chức năng",
  identity: "Định danh",
  integrations: "Tích hợp",
  seo: "SEO",
  extensions: "Mở rộng",
};
export const COLLECTION: Record<string, string> = {
  pages: "Trang",
  routes: "URL",
  navigation: "Menu",
  templates: "Khuôn mẫu",
  types: "Loại nội dung",
  entries: "Nội dung",
  taxonomies: "Phân loại",
  relationships: "Quan hệ",
  designTokens: "Biến thiết kế",
  components: "Khối giao diện",
  layouts: "Bố cục",
  responsiveRules: "Quy tắc màn hình",
  media: "Ảnh, video",
  documents: "Tài liệu",
  assetRelationships: "Liên kết tệp",
  interactions: "Tương tác",
  forms: "Biểu mẫu",
  workflows: "Quy trình",
  businessRules: "Quy tắc nghiệp vụ",
  userProfiles: "Người dùng",
  roles: "Vai trò",
  permissionModels: "Cách đăng nhập",
  services: "Dịch vụ nhúng",
  apis: "API",
  webhooks: "Webhook",
  dependencies: "Phụ thuộc",
  metadata: "Thẻ SEO",
  redirects: "Chuyển hướng",
  canonicalUrls: "URL chính",
  structuredData: "Dữ liệu có cấu trúc",
};
export const LAYER: Record<Layer, string> = {
  compatibility: "Phiên bản",
  schema: "Schema",
  structural: "Liên kết",
  semantic: "Ngữ nghĩa",
  provenance: "Nguồn gốc",
  completeness: "Tính đầy đủ",
  security: "Bảo mật",
};
export const IMPACT: Record<Loss["impact"], string> = { high: "Cao", medium: "Vừa", low: "Thấp" };
export const LOSS: Record<Loss["status"], string> = {
  partially_mapped: "Ánh xạ một phần",
  unmapped: "Chưa ánh xạ",
  unsupported: "Chưa đọc được",
  excluded_by_policy: "Loại theo chính sách",
  requires_human_review: "Cần người xem",
};
export const DECISION: Record<Decision, string> = {
  approved: "Đúng",
  rejected: "Sai",
  corrected: "Đã sửa",
  accepted_loss: "Chấp nhận",
  needs_work: "Trả lại",
};
export const READING: Record<string, string> = {
  page_type: "Kiểu trang",
  page_hierarchy: "Trang cha",
  content_type: "Loại nội dung",
  content_type_definition: "Định nghĩa loại nội dung",
  template_grouping: "Nhóm khuôn mẫu",
  component_classification: "Loại khối giao diện",
  form_purpose: "Mục đích biểu mẫu",
  route_existence: "URL trong menu",
};
export const BASIS = {
  owner: "Chủ website",
  written_consent: "Chủ website đồng ý bằng văn bản",
  contract: "Theo hợp đồng",
};
export const when = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
/** Canonical values people meet in the interface. Unknown ones are shown as they are. */
const VALUE: Record<string, string> = {
  homepage: "trang chủ",
  standard: "trang thường",
  listing: "trang danh sách",
  content_detail: "trang chi tiết",
  page: "trang",
  article: "bài viết",
  product: "sản phẩm",
  event: "sự kiện",
  taxonomy: "phân loại",
  login: "đăng nhập",
  search: "tìm kiếm",
  contact: "liên hệ",
  newsletter: "nhận tin",
  comment: "bình luận",
  protected_content: "mở nội dung có mật khẩu",
  unknown: "chưa rõ mục đích",
  header: "đầu trang",
  footer: "chân trang",
  hero: "khối mở đầu",
  search_interface: "ô tìm kiếm",
  image_gallery: "bộ ảnh",
  article_list: "danh sách bài",
  card: "thẻ",
  call_to_action: "nút kêu gọi",
};
export const value = (v: string) => VALUE[v] ?? v;
