import type { MemberRow, Role } from "@webos/contracts";
import { useMe } from "../App.js";
import { useApi, useSend } from "../api.js";
import { ROLE, when } from "../labels.js";
import { Card, Chip, Empty, Failure, inputClass, Loading } from "../ui.js";

const MAY: Record<Role, string> = {
  admin: "Làm mọi việc, cấp vai trò",
  operator: "Thêm website, khảo sát",
  reviewer: "Duyệt, nghiệm thu, xem nhật ký",
  viewer: "Chỉ xem",
};
export function Members() {
  const q = useApi<MemberRow[]>("/v1/members");
  const me = useMe();
  const waiting =
    q.data?.filter((m) => !m.role && m.principalId !== me.data?.principalId).length ?? 0;
  return (
    <>
      <h1 className="font-brand text-2xl font-semibold">Thành viên</h1>
      <Loading of={q} />
      {q.data && (
        <>
          <Card title={waiting ? `${waiting} người chờ vai trò` : "Vai trò trong WebOS"}>
            <p className="mb-3 text-sm text-muted">
              Người của tổ chức xuất hiện ở đây sau lần đăng nhập đầu tiên. Việc mời và cho nghỉ làm
              ở IIOS.
            </p>
            <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {(Object.keys(MAY) as Role[]).map((r) => (
                <li key={r}>
                  <span className="font-medium">{ROLE[r]}:</span> {MAY[r]}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            {!q.data.length && <Empty>Chưa có ai đăng nhập.</Empty>}
            <ul className="divide-y divide-border">
              {[...q.data]
                .sort((a, b) => Number(!!a.role) - Number(!!b.role))
                .map((m) => (
                  <Row key={m.principalId} m={m} self={m.principalId === me.data?.principalId} />
                ))}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
function Row({ m, self }: { m: MemberRow; self: boolean }) {
  const send = useSend<{ role: Role | null }>(
    `/v1/members/${encodeURIComponent(m.principalId)}/role`,
  );
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <div className="min-w-48 flex-1">
        <p className="font-medium">{m.displayName}</p>
        <p className="break-all text-xs text-muted">
          {m.principalId}
          {m.lastSignIn ? `, đăng nhập ${when(m.lastSignIn)}` : ""}
        </p>
      </div>
      {self ? (
        <Chip>Bạn</Chip>
      ) : (
        <select
          aria-label={`Vai trò của ${m.displayName}`}
          value={m.role ?? ""}
          disabled={send.isPending}
          onChange={(e) => send.mutate({ role: (e.target.value || null) as Role | null })}
          className={`${inputClass} !w-44`}
        >
          <option value="">Chưa có vai trò</option>
          {(Object.keys(MAY) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE[r]}
            </option>
          ))}
        </select>
      )}
      <Failure error={send.error} />
    </li>
  );
}
