import type { AuditEvent } from "@webos/contracts";
import { useApi } from "../api.js";
import { when } from "../labels.js";
import { Card, Chip, Empty, Loading } from "../ui.js";

const ACTION: Record<string, string> = {
  "auth.sign_in": "Đăng nhập",
  "member.role": "Đổi vai trò",
  "project.create": "Thêm website",
  "run.start": "Bắt đầu khảo sát",
  "run.cancel": "Dừng khảo sát",
  "snapshot.review": "Ghi quyết định",
  "snapshot.accept": "Nghiệm thu bản chụp",
};
export function Audit() {
  const q = useApi<AuditEvent[]>("/v1/audit");
  return (
    <>
      <h1 className="font-brand text-2xl font-semibold">Nhật ký</h1>
      <Loading of={q} />
      {q.data && (
        <Card>
          {!q.data.length && <Empty>Chưa có sự kiện nào.</Empty>}
          <ul className="divide-y divide-border text-sm">
            {q.data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
                <span className="w-32 text-muted">{when(e.at)}</span>
                <span className="font-medium">{ACTION[e.action] ?? e.action}</span>
                <span>{e.by}</span>
                {e.outcome === "denied" && <Chip tone="danger">Bị từ chối</Chip>}
                <span className="break-all font-mono text-xs text-muted">
                  {Object.entries(e.resource)
                    .map(([k, v]) => `${k}=${String(v)}`)
                    .join("  ")}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
