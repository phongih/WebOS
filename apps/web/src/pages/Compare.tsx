import type { SnapshotComparison } from "@webos/contracts";
import { Link, useParams } from "react-router-dom";
import { useApi } from "../api.js";
import { ADAPTER, value, when } from "../labels.js";
import { Card, Empty, Loading, Stat } from "../ui.js";

const KIND: Record<string, string> = {
  page: "Trang",
  route: "URL",
  entry: "Nội dung",
  asset: "Ảnh, video",
  document: "Tài liệu",
  form: "Biểu mẫu",
  redirect: "Chuyển hướng",
  integration: "Dịch vụ nhúng",
};
const FIELD: Record<string, string> = {
  title: "tiêu đề",
  locale: "ngôn ngữ",
  status: "trạng thái",
  path: "đường dẫn",
  targetType: "loại đích",
  targetId: "đích",
  httpStatus: "mã HTTP",
  publishedAt: "ngày đăng",
  altText: "mô tả ảnh",
  id: "định danh (URL đổi)",
  fields: "các trường",
  filename: "tên tệp",
};
const readable = (id: string) => id.replace(/^[^:]+:/, "").replace(/-?[0-9a-f]{12}$/, "") || id;
export function Compare() {
  const { id, other } = useParams();
  const q = useApi<SnapshotComparison>(`/v1/snapshots/${id}/compare/${other}`);
  if (!q.data) return <Loading of={q} />;
  const c = q.data;
  const side = (s: SnapshotComparison["left"]) =>
    c.mode === "adapters" ? (ADAPTER[s.adapter] ?? s.adapter) : when(s.createdAt);
  const [l, r] = [side(c.left), side(c.right)];
  const sum = (f: (k: SnapshotComparison["kinds"][number]) => number) =>
    c.kinds.reduce((n, k) => n + f(k), 0);
  const diffs = c.kinds.flatMap((k) => k.differences.map((d) => ({ ...d, kind: k.kind })));
  return (
    <>
      <div>
        <Link to={`/snapshots/${id}`} className="text-sm text-brand-ink hover:underline">
          Về bản chụp
        </Link>
        <h1 className="font-brand text-2xl font-semibold">
          {c.mode === "adapters" ? "Hai cách đọc cùng một website" : "Website ở hai thời điểm"}
        </h1>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Khớp hoàn toàn"
          value={c.agreement === null ? "Không có phần chung" : `${Math.floor(c.agreement * 100)}%`}
          tone="success"
          note={`${sum((k) => k.agreeing)} trên ${sum((k) => k.matched)} mục có ở cả hai`}
        />
        <Stat label="Khác nhau" value={diffs.length} tone="amber" />
        <Stat label={`Chỉ có ở ${l}`} value={sum((k) => k.onlyLeft.length)} />
        <Stat label={`Chỉ có ở ${r}`} value={sum((k) => k.onlyRight.length)} tone="violet" />
      </div>
      <Card title="Những chỗ khác nhau">
        {!diffs.length && <Empty>Không có khác biệt ở phần chung.</Empty>}
        {diffs.length > 0 && (
          <div className="hidden gap-1 border-b border-border pb-2 text-sm font-semibold md:grid md:grid-cols-[16rem_1fr_1fr]">
            <span>Mục</span>
            <span>{l}</span>
            <span>{r}</span>
          </div>
        )}
        <ul className="divide-y divide-border text-sm">
          {diffs.map((d, i) => (
            <li key={i} className="grid gap-1 py-2.5 md:grid-cols-[16rem_1fr_1fr]">
              <span>
                <span className="font-medium">
                  {KIND[d.kind]} {readable(d.id)}
                </span>
                , {FIELD[d.field] ?? d.field}
              </span>
              <span className="break-words">{value(d.left) || "(trống)"}</span>
              <span className="break-words">{value(d.right) || "(trống)"}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Chỉ thấy ở một bên">
        <div className="space-y-4 text-sm">
          {c.kinds
            .filter((k) => k.onlyLeft.length + k.onlyRight.length)
            .map((k) => (
              <div key={k.kind} className="grid gap-x-6 gap-y-1 md:grid-cols-[8rem_1fr_1fr]">
                <h3 className="font-semibold">{KIND[k.kind]}</h3>
                {(
                  [
                    [l, k.onlyLeft],
                    [r, k.onlyRight],
                  ] as const
                ).map(([t, xs], i) => (
                  <p key={i} className="break-words">
                    <span className="text-muted">{t}:</span>{" "}
                    {xs.map(readable).join(", ") || "không có"}
                  </p>
                ))}
              </div>
            ))}
        </div>
      </Card>
    </>
  );
}
