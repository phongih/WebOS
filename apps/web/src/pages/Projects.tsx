import type { ProjectHead, ProjectInput } from "@webos/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMe } from "../App.js";
import { useApi, useSend } from "../api.js";
import { BASIS, when } from "../labels.js";
import { Button, Card, Chip, Empty, Failure, Field, inputClass, Loading, Stat } from "../ui.js";
import { SnapshotState } from "./Project.js";

export function Projects() {
  const q = useApi<ProjectHead[]>("/v1/projects", {
    refetchInterval: (x) => (x.state.data?.some((p) => p.running) ? 2000 : false),
  });
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const p = q.data ?? [];
  const latest = p.flatMap((x) => (x.latest ? [x.latest] : []));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-2xl font-semibold">Website</h1>
        {me.data?.permissions.includes("project:write") && !adding && (
          <Button onClick={() => setAdding(true)}>+ Thêm website</Button>
        )}
      </div>
      {adding && <NewProject onClose={() => setAdding(false)} />}
      <Loading of={q} />
      {q.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Website" value={p.length} />
            <Stat label="Đã khảo sát" value={latest.length} tone="violet" />
            <Stat
              label="Chờ quyết định"
              value={latest.filter((s) => !s.accepted).length}
              tone="amber"
              note="bản chụp mới nhất chưa nghiệm thu"
            />
            <Stat
              label="Đã nghiệm thu"
              value={latest.filter((s) => s.accepted).length}
              tone="success"
            />
          </div>
          {!p.length && (
            <Card>
              <Empty>Chưa có website nào. Thêm địa chỉ đầu tiên để khảo sát.</Empty>
            </Card>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {p.map((x) => (
              <Link
                key={x.id}
                to={`/projects/${x.id}`}
                className="block rounded-w-lg border border-border bg-surface p-5 hover:border-brand"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-brand text-lg font-semibold">{x.name}</h2>
                  {x.running ? (
                    <Chip tone="brand">Đang khảo sát</Chip>
                  ) : x.latest ? (
                    <SnapshotState s={x.latest} />
                  ) : (
                    <Chip>Chưa khảo sát</Chip>
                  )}
                </div>
                <p className="mt-0.5 break-all text-sm text-muted">{x.sourceUrl}</p>
                {x.latest && (
                  <p className="mt-3 text-sm">
                    {x.latest.stats.counts["structure.pages"]} trang,{" "}
                    {x.latest.stats.counts["behavior.forms"]} biểu mẫu, {x.latest.stats.losses.high}{" "}
                    mất mát lớn. <span className="text-muted">Chụp {when(x.latest.createdAt)}</span>
                  </p>
                )}
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
function NewProject({ onClose }: { onClose: () => void }) {
  const go = useNavigate();
  const send = useSend<ProjectInput, { id: string }>("/v1/projects", (r) =>
    go(`/projects/${r.id}`),
  );
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    send.mutate(Object.fromEntries(new FormData(e.currentTarget)) as unknown as ProjectInput);
  };
  return (
    <Card title="Thêm website">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <Field label="Tên">
          <input name="name" required maxLength={120} className={inputClass} />
        </Field>
        <Field label="Địa chỉ">
          <input
            name="sourceUrl"
            type="url"
            required
            placeholder="https://"
            className={inputClass}
          />
        </Field>
        <Field label="Căn cứ được khảo sát">
          <select name="authorizationBasis" className={inputClass}>
            {Object.entries(BASIS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Ghi rõ căn cứ"
          hint="Ví dụ: số hợp đồng, người đồng ý, ngày. Được lưu vào nhật ký."
        >
          <input
            name="authorizationNote"
            required
            minLength={5}
            maxLength={500}
            className={inputClass}
          />
        </Field>
        <div className="flex gap-2 md:col-span-2">
          <Button type="submit" disabled={send.isPending}>
            Thêm website
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Huỷ
          </Button>
        </div>
        <div className="md:col-span-2">
          <Failure error={send.error} />
        </div>
      </form>
    </Card>
  );
}
