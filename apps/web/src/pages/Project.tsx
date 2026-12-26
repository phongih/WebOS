import type { ProjectDetail, Run, RunInput, SnapshotHead } from "@webos/contracts";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMe } from "../App.js";
import { useApi, useSend } from "../api.js";
import { ADAPTER, BASIS, RUN, when } from "../labels.js";
import { Button, Card, Chip, Empty, Failure, Field, inputClass, Loading } from "../ui.js";

export const SnapshotState = ({ s }: { s: SnapshotHead }) =>
  !s.valid ? (
    <Chip tone="danger">Không hợp lệ</Chip>
  ) : s.accepted ? (
    <Chip tone="success">Đã nghiệm thu</Chip>
  ) : (
    <Chip tone="amber">Chờ quyết định</Chip>
  );

export function Project() {
  const { id } = useParams();
  const q = useApi<ProjectDetail>(`/v1/projects/${id}`, {
    refetchInterval: (x) => (x.state.data?.running ? 1000 : false),
  });
  const me = useMe();
  const go = useNavigate();
  const [pick, setPick] = useState<string[]>([]);
  if (!q.data) return <Loading of={q} />;
  const p = q.data;
  const live = p.runs.find((r) => r.status === "running");
  const ended = p.runs.filter((r) => r.status === "failed" || r.status === "cancelled").slice(0, 3);
  const mayRun = me.data?.permissions.includes("run:start");
  return (
    <>
      <div>
        <Link to="/" className="text-sm text-brand-ink hover:underline">
          Website
        </Link>
        <h1 className="font-brand text-2xl font-semibold">{p.name}</h1>
        <p className="break-all text-sm text-muted">{p.sourceUrl}</p>
        <p className="mt-1 text-sm text-muted">
          Căn cứ: {BASIS[p.authorizationBasis]}. {p.authorizationNote}
        </p>
      </div>
      {live ? <Live run={live} mayCancel={!!mayRun} /> : mayRun && <Start id={p.id} />}
      <Card
        title="Bản chụp"
        aside={
          p.snapshots.length > 1 && (
            <Button
              kind="quiet"
              disabled={pick.length !== 2}
              onClick={() => go(`/snapshots/${pick[0]}/compare/${pick[1]}`)}
            >
              So sánh hai bản đã chọn
            </Button>
          )
        }
      >
        {!p.snapshots.length && <Empty>Chưa có bản chụp nào.</Empty>}
        <ul className="divide-y divide-border">
          {p.snapshots.map((s, i) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              {p.snapshots.length > 1 && (
                <input
                  type="checkbox"
                  aria-label={`Chọn bản chụp ${when(s.createdAt)} để so sánh`}
                  checked={pick.includes(s.id)}
                  onChange={(e) =>
                    setPick(
                      e.target.checked ? [...pick, s.id].slice(-2) : pick.filter((x) => x !== s.id),
                    )
                  }
                  className="h-4 w-4"
                />
              )}
              <Link
                to={`/snapshots/${s.id}`}
                className="font-medium text-brand-ink hover:underline"
              >
                {when(s.createdAt)}
              </Link>
              <span className="text-sm">{ADAPTER[s.adapter] ?? s.adapter}</span>
              <span className="text-sm text-muted">
                {s.stats.counts["structure.pages"]} trang, {s.stats.losses.high} mất mát lớn
              </span>
              {p.snapshots.slice(i + 1).find((x) => x.adapter === s.adapter)?.contentHash ===
                s.contentHash && <Chip>Không đổi so với lần trước</Chip>}
              <span className="ml-auto">
                <SnapshotState s={s} />
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {ended.length > 0 && (
        <Card title="Lượt không hoàn thành">
          <ul className="space-y-2 text-sm">
            {ended.map((r) => (
              <li key={r.id}>
                <Chip tone={r.status === "failed" ? "danger" : "neutral"}>{RUN[r.status]}</Chip>{" "}
                {when(r.startedAt)}, {ADAPTER[r.adapter]}.{" "}
                <span className="text-muted">{r.error}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
function Start({ id }: { id: string }) {
  const send = useSend<RunInput>(`/v1/projects/${id}/runs`);
  const [adapter, setAdapter] = useState<RunInput["adapter"]>("generic-crawler");
  const [maxPages, setMax] = useState(100);
  return (
    <Card title="Khảo sát website">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-64 flex-1">
          <Field
            label="Cách đọc"
            hint={
              adapter === "wordpress"
                ? "Đọc nội dung, phân loại và tệp qua REST API. Menu và giao diện cần thêm cách thu thập công khai."
                : "Đọc như khách truy cập, theo robots.txt. Không thấy phần xử lý phía máy chủ."
            }
          >
            <select
              className={inputClass}
              value={adapter}
              onChange={(e) => setAdapter(e.target.value as RunInput["adapter"])}
            >
              {Object.entries(ADAPTER).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="w-32">
          <Field label="Tối đa" hint="trang mỗi loại">
            <input
              type="number"
              min={1}
              max={500}
              value={maxPages}
              onChange={(e) => setMax(Number(e.target.value))}
              className={inputClass}
            />
          </Field>
        </div>
        <Button
          className="mb-6"
          disabled={send.isPending || !(maxPages >= 1 && maxPages <= 500)}
          onClick={() => send.mutate({ adapter, maxPages })}
        >
          Bắt đầu khảo sát
        </Button>
      </div>
      <Failure error={send.error} />
    </Card>
  );
}
function Live({ run, mayCancel }: { run: Run; mayCancel: boolean }) {
  const cancel = useSend<object>(`/v1/runs/${run.id}/cancel`);
  const p = run.progress;
  return (
    <Card
      title="Đang khảo sát"
      aside={
        mayCancel && (
          <Button kind="quiet" disabled={cancel.isPending} onClick={() => cancel.mutate({})}>
            Dừng
          </Button>
        )
      }
    >
      <p role="status" className="text-sm">
        {p ? (
          <>
            Đã đọc {p.done}
            {p.queued ? `, còn ít nhất ${p.queued}` : ""}.{" "}
            <span className="break-all text-muted">{p.current}</span>
          </>
        ) : (
          "Đang kết nối tới website…"
        )}
      </p>
    </Card>
  );
}
