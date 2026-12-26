import type { Decision, Review, ReviewInput, SnapshotDetail } from "@webos/contracts";
import { REVIEW_BELOW } from "@webos/contracts";
import type {
  Availability,
  CanonicalWebsiteIR,
  DomainName,
  Entity,
  Interpretation,
  Loss,
  NavigationItem,
  Page,
} from "@webos/ir";
import type { TargetCompatibilityResult } from "@webos/targets";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMe } from "../App.js";
import { useApi, useSend } from "../api.js";
import {
  ADAPTER,
  AVAILABILITY,
  COLLECTION,
  DECISION,
  DOMAIN,
  IMPACT,
  LAYER,
  LOSS,
  READING,
  value,
  when,
} from "../labels.js";
import {
  Button,
  Card,
  Chip,
  Drawer,
  Empty,
  Failure,
  Field,
  inputClass,
  Loading,
  Stat,
  type Tone,
} from "../ui.js";
import { SnapshotState } from "./Project.js";

const TABS = {
  overview: "Tổng quan",
  decide: "Cần quyết định",
  structure: "Cấu trúc",
  content: "Nội dung",
  look: "Giao diện",
  behavior: "Chức năng",
  targets: "Kiến trúc đích",
  checks: "Kiểm định",
} as const;
type Tab = keyof typeof TABS;
const STATE: Record<Availability, Tone> = {
  present: "success",
  absent: "neutral",
  unknown: "amber",
  unsupported: "violet",
  not_applicable: "neutral",
};
type Explain = (e: Entity, name: string) => void;

export function Snapshot() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") ?? "overview") as Tab;
  const s = useApi<SnapshotDetail>(`/v1/snapshots/${id}`);
  const ir = useApi<CanonicalWebsiteIR>(`/v1/snapshots/${id}/ir`, { staleTime: Infinity });
  const [why, setWhy] = useState<{ e: Entity; name: string } | null>(null);
  if (!s.data || !ir.data) return <Loading of={s.data ? ir : s} />;
  const d = s.data;
  const open = d.blockers.losses.length + d.blockers.interpretations.length;
  const explain: Explain = (e, name) => setWhy({ e, name });
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/projects/${d.projectId}`} className="text-sm text-brand-ink hover:underline">
            {d.projectName}
          </Link>
          <h1 className="font-brand text-2xl font-semibold">Bản chụp {when(d.createdAt)}</h1>
          <p className="text-sm text-muted">
            {ADAPTER[d.adapter]}, nền tảng:{" "}
            {d.manifest.sourcePlatform.type === "unknown"
              ? "chưa nhận ra"
              : `${d.manifest.sourcePlatform.type} ${d.manifest.sourcePlatform.version ?? ""}`}
          </p>
        </div>
        <SnapshotState s={d} />
      </div>
      <div
        role="tablist"
        aria-label="Phần của bản chụp"
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-controls="panel"
            aria-selected={t === tab}
            onClick={() => setParams({ tab: t }, { replace: true })}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${t === tab ? "border-brand text-brand-ink" : "border-transparent text-muted hover:text-fg"}`}
          >
            {TABS[t]}
            {t === "decide" && open > 0 && !d.accepted ? ` (${open})` : ""}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel" aria-labelledby={`tab-${tab}`} className="space-y-5">
        {tab === "overview" && (
          <Overview d={d} ir={ir.data} open={open} go={(t) => setParams({ tab: t })} />
        )}
        {tab === "decide" && <Decide d={d} ir={ir.data} />}
        {tab === "structure" && <Structure ir={ir.data} explain={explain} />}
        {tab === "content" && <Content ir={ir.data} explain={explain} />}
        {tab === "look" && <Look ir={ir.data} explain={explain} />}
        {tab === "behavior" && <Behavior ir={ir.data} explain={explain} />}
        {tab === "targets" && <Targets id={d.id} />}
        {tab === "checks" && <Checks d={d} />}
      </div>
      {why && (
        <Why
          ir={ir.data}
          e={why.e}
          name={why.name}
          reviews={d.reviews}
          onClose={() => setWhy(null)}
        />
      )}
    </>
  );
}

function Overview({
  d,
  ir,
  open,
  go,
}: {
  d: SnapshotDetail;
  ir: CanonicalWebsiteIR;
  open: number;
  go: (t: Tab) => void;
}) {
  const c = d.stats.counts;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Trang"
          value={c["structure.pages"]}
          note={`${c["structure.routes"]} URL, ${c["seo.redirects"]} chuyển hướng`}
        />
        <Stat
          label="Nội dung"
          value={c["content.entries"]}
          tone="violet"
          note={`${c["content.types"]} loại, ${c["content.taxonomies"]} mục phân loại`}
        />
        <Stat
          label="Mất mát lớn"
          value={d.stats.losses.high}
          tone={d.stats.losses.high ? "amber" : "success"}
          note={`${d.stats.losses.medium} vừa, ${d.stats.losses.low} thấp`}
        />
        <Stat
          label="Còn chờ quyết định"
          value={d.accepted ? 0 : open}
          tone={open && !d.accepted ? "danger" : "success"}
        />
      </div>
      <Accept d={d} open={open} go={go} />
      <Card title="Đã thấy gì, chưa thấy gì">
        <p className="mb-3 text-sm text-muted">
          “Chưa biết” nghĩa là cách đọc này không đủ để kết luận, không phải là website không có.
        </p>
        <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
          {(Object.keys(DOMAIN) as DomainName[])
            .filter((k) => k in d.stats.availability)
            .map((k) => (
              <div key={k}>
                <h3 className="mb-1.5 font-semibold">{DOMAIN[k]}</h3>
                <ul className="space-y-1.5 text-sm">
                  {Object.keys(COLLECTION)
                    .flatMap((col) => {
                      const v = ir[k].coverage[col];
                      return v ? [[col, v] as const] : [];
                    })
                    .map(([col, v]) => (
                      <li key={col} className="flex items-start gap-2">
                        <span className="w-32 shrink-0">{COLLECTION[col]}</span>
                        <span className="shrink-0">
                          <Chip tone={STATE[v.availability]}>
                            {v.availability === "present"
                              ? c[`${k}.${col}`]
                              : AVAILABILITY[v.availability]}
                          </Chip>
                        </span>
                        {v.reason && <span className="text-xs text-muted">{v.reason}</span>}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
        </div>
      </Card>
    </>
  );
}
function Accept({ d, open, go }: { d: SnapshotDetail; open: number; go: (t: Tab) => void }) {
  const me = useMe();
  const send = useSend<{ note: string }>(`/v1/snapshots/${d.id}/accept`);
  const [note, setNote] = useState("");
  if (d.acceptance)
    return (
      <Card title="Đã nghiệm thu">
        <p className="text-sm">
          {d.acceptance.by}, {when(d.acceptance.at)}: {d.acceptance.note}
        </p>
      </Card>
    );
  if (d.blockers.invalid)
    return (
      <Card title="Chưa nghiệm thu được">
        <p className="text-sm">Bản chụp không qua kiểm định. Xem tab Kiểm định rồi khảo sát lại.</p>
      </Card>
    );
  if (open)
    return (
      <Card title="Cần chú ý" aside={<Button onClick={() => go("decide")}>Xem {open} mục</Button>}>
        <p className="text-sm">
          {d.blockers.losses.length} mất mát lớn và {d.blockers.interpretations.length} diễn giải có
          độ tin cậy dưới {REVIEW_BELOW * 100}% cần người quyết định trước khi nghiệm thu.
        </p>
      </Card>
    );
  return (
    <Card title="Sẵn sàng nghiệm thu">
      {me.data?.permissions.includes("snapshot:accept") ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <Field label="Ghi chú nghiệm thu">
              <input
                className={inputClass}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </div>
          <Button
            disabled={note.trim().length < 5 || send.isPending}
            onClick={() => send.mutate({ note })}
          >
            Nghiệm thu bản chụp
          </Button>
          <Failure error={send.error} />
        </div>
      ) : (
        <p className="text-sm">Mọi mục đã có quyết định. Chờ người có quyền duyệt nghiệm thu.</p>
      )}
    </Card>
  );
}

function Decide({ d, ir }: { d: SnapshotDetail; ir: CanonicalWebsiteIR }) {
  const me = useMe();
  const may = !d.accepted && !!me.data?.permissions.includes("review:write");
  const [all, setAll] = useState(false);
  const must = new Set([...d.blockers.losses, ...d.blockers.interpretations]);
  const decided = new Map(d.reviews.map((r) => [r.targetId, r]));
  const show = (id: string) => all || must.has(id);
  const order = { high: 0, medium: 1, low: 2 };
  const losses = ir.provenance.losses
    .filter((l) => show(l.id))
    .sort((a, b) => order[a.impact] - order[b.impact]);
  const groups = Object.entries(
    Object.groupBy(
      ir.provenance.interpretations.filter((i) => show(i.id)),
      (i) => `${i.interpretationType}\0${i.result}\0${i.confidence}`,
    ),
  ) as [string, Interpretation[]][];
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
          className="h-4 w-4"
        />{" "}
        Hiện cả những mục không bắt buộc và đã quyết định
      </label>
      <Card title={`Mất mát (${losses.length})`}>
        {!losses.length && <Empty>Không còn mất mát nào chờ quyết định.</Empty>}
        <ul className="divide-y divide-border">
          {losses.map((l) => (
            <LossRow key={l.id} l={l} snapshot={d.id} may={may} r={decided.get(l.id)} />
          ))}
        </ul>
      </Card>
      <Card title={`Diễn giải (${groups.reduce((n, [, g]) => n + g.length, 0)})`}>
        <p className="mb-2 text-sm text-muted">
          Độ tin cậy cho biết hệ thống chắc đến đâu, không chứng minh là đúng. Các mục giống nhau
          được gộp để duyệt một lần.
        </p>
        {!groups.length && <Empty>Không còn diễn giải nào chờ quyết định.</Empty>}
        <ul className="divide-y divide-border">
          {groups.map(([k, g]) => (
            <ReadingRow key={k} g={g} ir={ir} snapshot={d.id} may={may} r={decided.get(g[0]!.id)} />
          ))}
        </ul>
      </Card>
    </>
  );
}
const Decided = ({ r }: { r: Review | undefined }) =>
  r ? (
    <p className="mt-1 text-sm">
      <Chip tone={r.decision === "needs_work" || r.decision === "rejected" ? "danger" : "success"}>
        {DECISION[r.decision]}
      </Chip>{" "}
      {r.by}, {when(r.at)}
      {r.correction ? `: ${r.correction}` : ""}
      {r.note ? `: ${r.note}` : ""}
    </p>
  ) : null;
function DecisionBar({
  snapshot,
  ids,
  options,
}: {
  snapshot: string;
  ids: string[];
  options: Decision[];
}) {
  const [pending, setPending] = useState<Decision | null>(null);
  const [text, setText] = useState("");
  const send = useSend<ReviewInput>(
    `/v1/snapshots/${snapshot}/reviews`,
    () => (setPending(null), setText("")),
  );
  const go = (decision: Decision) =>
    send.mutate({
      targetIds: ids,
      decision,
      ...(decision === "corrected" ? { correction: text } : text ? { note: text } : {}),
    });
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button
            key={o}
            kind="quiet"
            aria-expanded={o === "approved" ? undefined : pending === o}
            disabled={send.isPending}
            onClick={() => (o === "approved" ? go(o) : setPending(pending === o ? null : o))}
          >
            {o === "corrected" ? "Sửa lại" : DECISION[o]}
          </Button>
        ))}
      </div>
      {pending && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1">
            <Field label={pending === "corrected" ? "Giá trị đúng" : "Lý do"}>
              <input
                className={inputClass}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
          </div>
          <Button disabled={!text.trim() || send.isPending} onClick={() => go(pending)}>
            Lưu quyết định
          </Button>
        </div>
      )}
      <Failure error={send.error} />
    </div>
  );
}
function LossRow({
  l,
  snapshot,
  may,
  r,
}: {
  l: Loss;
  snapshot: string;
  may: boolean;
  r: Review | undefined;
}) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={l.impact === "high" ? "danger" : l.impact === "medium" ? "amber" : "neutral"}>
          {IMPACT[l.impact]}
        </Chip>
        <Chip>{DOMAIN[l.category]}</Chip>
        <span className="text-sm text-muted">{LOSS[l.status]}</span>
      </div>
      <p className="mt-1">{l.reason}</p>
      <p className="break-all text-xs text-muted">{l.sourceRef}</p>
      <Decided r={r} />
      {may && (
        <DecisionBar snapshot={snapshot} ids={[l.id]} options={["accepted_loss", "needs_work"]} />
      )}
    </li>
  );
}
function ReadingRow({
  g,
  ir,
  snapshot,
  may,
  r,
}: {
  g: Interpretation[];
  ir: CanonicalWebsiteIR;
  snapshot: string;
  may: boolean;
  r: Review | undefined;
}) {
  const names = useMemo(
    () => new Map([...ir.structure.pages, ...ir.content.entries].map((x) => [x.id, x.title])),
    [ir],
  );
  const i = g[0]!;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">
          {READING[i.interpretationType] ?? i.interpretationType}: {value(i.result)}
        </span>
        <Chip tone={i.confidence < REVIEW_BELOW ? "amber" : "neutral"}>
          Tin cậy {Math.round(i.confidence * 100)}%
        </Chip>
        {g.length > 1 && <Chip>{g.length} mục</Chip>}
      </div>
      <p className="mt-1 text-sm text-muted">
        {g
          .slice(0, 8)
          .map((x) => names.get(x.entityRef) ?? x.entityRef.replace(/-[0-9a-f]{12}$/, ""))
          .join(", ")}
        {g.length > 8 ? ` và ${g.length - 8} mục khác` : ""}
      </p>
      <Decided r={r} />
      {may && (
        <DecisionBar
          snapshot={snapshot}
          ids={g.map((x) => x.id)}
          options={["approved", "corrected", "rejected"]}
        />
      )}
    </li>
  );
}

const Named = ({
  e,
  name,
  explain,
  children,
}: {
  e: Entity;
  name: string;
  explain: Explain;
  children?: ReactNode;
}) => (
  <span>
    <button
      type="button"
      onClick={() => explain(e, name)}
      className="text-left font-medium text-brand-ink hover:underline"
    >
      {name}
    </button>
    {children}
  </span>
);
/** Why does WebOS believe this? (§15.1) */
function Why({
  ir,
  e,
  name,
  reviews,
  onClose,
}: {
  ir: CanonicalWebsiteIR;
  e: Entity;
  name: string;
  reviews: Review[];
  onClose: () => void;
}) {
  const P = ir.provenance;
  const readings = P.interpretations.filter((i) => i.entityRef === e.id);
  const losses = P.losses.filter((l) => l.targetRef === e.id);
  const evidence = P.evidence.filter((x) => e.evidenceRefs?.includes(x.id));
  return (
    <Drawer title={name} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <p className="break-all font-mono text-xs text-muted">{e.id}</p>
        <div>
          <h3 className="mb-1 font-semibold">Nguồn</h3>
          {e.sourceRefs?.length ? (
            e.sourceRefs.map((r) => (
              <p key={r.sourceId} className="break-all">
                {r.adapter}, {r.entityType} {r.sourceId}
              </p>
            ))
          ) : (
            <p className="text-muted">Không có mã riêng ở nguồn.</p>
          )}
        </div>
        <div>
          <h3 className="mb-1 font-semibold">Bằng chứng</h3>
          <ul className="space-y-2">
            {evidence.map((x) => (
              <li key={x.id}>
                <p className="break-all">{x.description}</p>
                <p className="break-all text-xs text-muted">
                  {when(x.capturedAt)} {x.contentHash?.slice(0, 23)}…
                </p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 font-semibold">Hệ thống suy ra</h3>
          {readings.length ? (
            <ul className="space-y-2">
              {readings.map((i) => (
                <li key={i.id}>
                  {READING[i.interpretationType] ?? i.interpretationType}: {value(i.result)} (tin
                  cậy {Math.round(i.confidence * 100)}%)
                  <Decided r={reviews.find((r) => r.targetId === i.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">Không suy diễn gì, chỉ ghi lại điều đã thấy.</p>
          )}
        </div>
        {losses.length > 0 && (
          <div>
            <h3 className="mb-1 font-semibold">Còn thiếu</h3>
            <ul className="list-disc space-y-1 pl-5">
              {losses.map((l) => (
                <li key={l.id}>{l.reason}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Drawer>
  );
}

function Structure({ ir, explain }: { ir: CanonicalWebsiteIR; explain: Explain }) {
  const S = ir.structure;
  const pathOf = new Map(
    S.routes.filter((r) => r.isCanonical && r.targetId).map((r) => [r.targetId, r.path]),
  );
  const kids = Map.groupBy(S.pages, (p) => p.parentId);
  const tree = (parent: string | null): ReactNode => {
    const xs = [...(kids.get(parent) ?? [])].sort((a, b) =>
      (pathOf.get(a.id) ?? "~").localeCompare(pathOf.get(b.id) ?? "~"),
    );
    return xs.length ? (
      <ul className={parent ? "ml-5 border-l border-border pl-4" : ""}>
        {xs.map((p: Page) => (
          <li key={p.id} className="py-1">
            <Named e={p} name={p.title} explain={explain}>
              {" "}
              <span className="break-all text-xs text-muted">
                {pathOf.get(p.id) ?? "(chưa công khai)"}
              </span>
              {p.status !== "published" && (
                <>
                  {" "}
                  <Chip tone="violet">{p.status === "draft" ? "Nháp" : p.status}</Chip>
                </>
              )}
              {ir.site.locales.length > 1 && (
                <>
                  {" "}
                  <Chip>{p.locale}</Chip>
                </>
              )}
            </Named>
            {tree(p.id)}
          </li>
        ))}
      </ul>
    ) : null;
  };
  const routes = new Map(S.routes.map((r) => [r.id, r]));
  const menu = (xs: NavigationItem[], deep = false): ReactNode => (
    <ul className={deep ? "ml-5 border-l border-border pl-4" : ""}>
      {xs.map((i) => (
        <li key={i.id} className="py-0.5">
          {i.label}{" "}
          <span className="break-all text-xs text-muted">
            {i.targetType === "route" ? routes.get(i.targetId!)?.path : i.externalUrl}
          </span>
          {i.children.length > 0 && menu(i.children, true)}
        </li>
      ))}
    </ul>
  );
  const odd = S.routes.filter((r) => r.targetType === "unknown");
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={`Cây trang (${S.pages.length})`}>
        <div className="text-sm">{tree(null)}</div>
      </Card>
      <div className="space-y-5">
        <Card title="Menu">
          {S.navigation.length ? (
            S.navigation.map((n) => (
              <div key={n.id} className="mb-3 text-sm">
                <h3 className="mb-1">
                  <Named e={n} name={n.name} explain={explain} />
                </h3>
                {menu(n.items)}
              </div>
            ))
          ) : (
            <Empty>{S.coverage.navigation?.reason}</Empty>
          )}
        </Card>
        <Card title="Chuyển hướng">
          {ir.seo.redirects.length ? (
            <ul className="space-y-1 text-sm">
              {ir.seo.redirects.map((r) => (
                <li key={r.id} className="break-all">
                  <Named e={r} name={r.sourcePath} explain={explain} /> tới {r.targetPath}{" "}
                  <Chip>{r.httpStatus}</Chip>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{ir.seo.coverage.redirects?.reason}</Empty>
          )}
        </Card>
        {odd.length > 0 && (
          <Card title="URL chưa rõ đích">
            <ul className="space-y-1 text-sm">
              {odd.map((r) => (
                <li key={r.id} className="break-all">
                  <Named e={r} name={r.path} explain={explain} />{" "}
                  <Chip tone={r.httpStatus ? "danger" : "amber"}>{r.httpStatus ?? "chưa đọc"}</Chip>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
function Content({ ir, explain }: { ir: CanonicalWebsiteIR; explain: Explain }) {
  const C = ir.content;
  const [type, setType] = useState("");
  const [find, setFind] = useState("");
  const tax = new Map(C.taxonomies.map((t) => [t.id, t.name]));
  const typeName = new Map(C.types.map((t) => [t.id, t.name]));
  const xs = C.entries.filter(
    (e) => (!type || e.typeRef === type) && e.title.toLowerCase().includes(find.toLowerCase()),
  );
  return (
    <Card
      title={`Nội dung (${xs.length})`}
      aside={
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Tìm theo tiêu đề"
            placeholder="Tìm theo tiêu đề"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            className={`${inputClass} !w-48`}
          />
          <select
            aria-label="Loại nội dung"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={`${inputClass} !w-44`}
          >
            <option value="">Mọi loại</option>
            {C.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      }
    >
      <ul className="divide-y divide-border text-sm">
        {xs.slice(0, 300).map((e) => {
          const summary = e.fields.summary;
          return (
            <li key={e.id} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Named e={e} name={e.title} explain={explain} />
                <Chip tone="brand">{typeName.get(e.typeRef)}</Chip>
                {e.taxonomyRefs.map((t) => (
                  <Chip key={t}>{tax.get(t)}</Chip>
                ))}
              </div>
              {summary && typeof summary.value === "string" && (
                <p className="mt-0.5 text-muted">{summary.value}</p>
              )}
              <p className="text-xs text-muted">
                Trường: {Object.keys(e.fields).join(", ") || "không có"}
              </p>
            </li>
          );
        })}
      </ul>
      {xs.length > 300 && (
        <p className="pt-3 text-sm text-muted">
          Hiện 300 mục đầu. Lọc để thấy phần còn lại ({xs.length - 300}).
        </p>
      )}
      {!xs.length && <Empty>Không có nội dung phù hợp.</Empty>}
    </Card>
  );
}
function Look({ ir, explain }: { ir: CanonicalWebsiteIR; explain: Explain }) {
  const { designTokens: T, components, coverage } = ir.presentation;
  const others = Object.entries(T).filter(([g]) => g !== "colors");
  const label: Record<string, string> = {
    typography: "Chữ",
    spacing: "Khoảng cách",
    borders: "Viền",
    radius: "Bo góc",
    shadows: "Đổ bóng",
    breakpoints: "Điểm ngắt",
    containerWidths: "Bề rộng khung",
  };
  return (
    <>
      <Card title="Màu">
        {T.colors ? (
          <ul className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
            {Object.entries(T.colors).map(([n, t]) => (
              <li key={n}>
                <span
                  aria-hidden
                  className="block h-10 rounded-w border border-border"
                  style={{ background: CSS.supports("color", t.value) ? t.value : undefined }}
                />
                <span className="break-all">{n}</span>
                <br />
                <span className="font-mono text-xs text-muted">{t.value}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{coverage.designTokens?.reason ?? "Không thấy biến màu nào."}</Empty>
        )}
      </Card>
      {others.length > 0 && (
        <Card title="Biến khác">
          <div className="grid gap-5 md:grid-cols-2">
            {others.map(([g, v]) => (
              <div key={g} className="text-sm">
                <h3 className="mb-1 font-semibold">{label[g]}</h3>
                <ul
                  className="max-h-60 space-y-0.5 overflow-y-auto"
                  tabIndex={0}
                  aria-label={label[g]}
                >
                  {Object.entries(v).map(([n, t]) => (
                    <li key={n} className="flex gap-3">
                      <span className="w-1/2 break-all">{n}</span>
                      <span className="w-1/2 break-all font-mono text-xs text-muted">
                        {t.value}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card title={`Khối giao diện (${components.length})`}>
        {components.length ? (
          <ul className="flex flex-wrap gap-2 text-sm">
            {components.map((c) => (
              <li key={c.id} className="rounded-w border border-border px-3 py-1.5">
                <Named e={c} name={c.name} explain={explain} />
                {c.availability === "unsupported" && (
                  <>
                    {" "}
                    <Chip tone="violet">Chưa đọc được</Chip>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{coverage.components?.reason}</Empty>
        )}
      </Card>
    </>
  );
}
function Behavior({ ir, explain }: { ir: CanonicalWebsiteIR; explain: Explain }) {
  const { forms, coverage } = ir.behavior;
  const integrations = [...ir.integrations.services, ...ir.integrations.apis];
  return (
    <>
      <Card title={`Biểu mẫu (${forms.length})`}>
        {!forms.length && <Empty>{coverage.forms?.reason}</Empty>}
        <ul className="divide-y divide-border text-sm">
          {forms.map((f) => (
            <li key={f.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Named e={f} name={f.name} explain={explain} />
                <Chip tone="brand">{value(f.purpose ?? "unknown")}</Chip>
                <Chip tone="amber">Thấy một phần</Chip>
              </div>
              <p className="mt-1">
                Trường:{" "}
                {f.fields
                  .map((x) => `${x.label ?? x.name}${x.required ? " (bắt buộc)" : ""}`)
                  .join(", ")}
              </p>
              <p className="break-all text-muted">
                Gửi tới: {f.submission.destination ?? "chưa biết"}, có ở {f.pageRefs?.length ?? 0}{" "}
                trang
              </p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title={`Tích hợp (${integrations.length})`}>
        {!integrations.length && <Empty>{ir.integrations.coverage.services?.reason}</Empty>}
        <ul className="divide-y divide-border text-sm">
          {integrations.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <Named e={i} name={i.provider} explain={explain} />
              <Chip>{i.integrationType}</Chip>
              {i.providerBasis === "unknown" && <Chip tone="amber">Chưa nhận ra</Chip>}
              <span className="break-all text-xs text-muted">{i.connection.endpoint}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
const CAP: Record<string, string> = {
  static_pages: "Trang",
  structured_content: "Nội dung có cấu trúc",
  content_editing: "Soạn nội dung",
  media: "Tệp",
  redirects: "Chuyển hướng",
  form_handling: "Xử lý biểu mẫu",
  search: "Tìm kiếm",
  authentication: "Đăng nhập",
  third_party_embeds: "Dịch vụ nhúng",
  multilingual: "Đa ngôn ngữ",
  catalog: "Danh mục sản phẩm",
  cart_and_payment: "Giỏ hàng, thanh toán",
  server_workflows: "Quy trình máy chủ",
};
function Targets({ id }: { id: string }) {
  const q = useApi<(TargetCompatibilityResult & { name: string })[]>(`/v1/snapshots/${id}/targets`);
  if (!q.data) return <Loading of={q} />;
  return (
    <>
      <p className="text-sm text-muted">
        Cùng một bản chụp, xét với hai kiến trúc khác hẳn nhau. Đây là đánh giá, chưa phải kế hoạch
        chuyển đổi: bước đó cần Migration Contract được duyệt.
      </p>
      <div className="grid items-start gap-5 md:grid-cols-2">
        {q.data.map((t) => (
          <Card key={t.profile} title={t.name}>
            <ul className="space-y-2.5 text-sm">
              {t.capabilities.map((c) => (
                <li key={c.capability}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {CAP[c.capability]} ({c.count})
                    </span>
                    <Chip
                      tone={
                        c.verdict === "supported"
                          ? "success"
                          : c.verdict === "needs_decision"
                            ? "amber"
                            : "danger"
                      }
                    >
                      {c.verdict === "supported"
                        ? "Đáp ứng"
                        : c.verdict === "needs_decision"
                          ? "Cần quyết định"
                          : "Không đáp ứng"}
                    </Chip>
                  </div>
                  <p className="text-muted">{c.note}</p>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
function Checks({ d }: { d: SnapshotDetail }) {
  const v = d.validation;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {(Object.keys(LAYER) as (keyof typeof LAYER)[]).map((l) => {
          const s = v.layers[l];
          return (
            <div key={l} className="rounded-w-lg border border-border bg-surface p-3">
              <p className="mb-1.5 text-sm font-medium">{LAYER[l]}</p>
              <Chip
                tone={
                  s === "passed"
                    ? "success"
                    : s === "failed"
                      ? "danger"
                      : s === "warning"
                        ? "amber"
                        : "neutral"
                }
              >
                {{ passed: "Đạt", failed: "Lỗi", warning: "Lưu ý", skipped: "Chưa chạy" }[s]}
              </Chip>
            </div>
          );
        })}
      </div>
      <Card title="Chi tiết">
        {v.findings.length ? (
          <ul className="space-y-2 text-sm">
            {v.findings.slice(0, 200).map((f, i) => (
              <li key={i}>
                <Chip
                  tone={
                    f.severity === "error"
                      ? "danger"
                      : f.severity === "warning"
                        ? "amber"
                        : "neutral"
                  }
                >
                  {{ error: "Lỗi", warning: "Lưu ý", info: "Thông tin" }[f.severity]}
                </Chip>{" "}
                <span className="font-mono text-xs">{f.code}</span> {f.message}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Không có ghi nhận nào.</Empty>
        )}
      </Card>
      <Card title="Dấu vết">
        <dl className="space-y-2 text-sm">
          {(
            [
              ["Mã nội dung", d.contentHash],
              ["Mã tài liệu", d.documentHash],
              ["Phiên bản schema", d.manifest.schemaVersion],
              ["Adapter", `${d.manifest.sourceAdapter.name} ${d.manifest.sourceAdapter.version}`],
              ["Cách trích xuất", d.manifest.extractionProfile],
            ] as const
          ).map(([k, x]) => (
            <div key={k} className="grid gap-x-4 sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted">{k}</dt>
              <dd className="break-all font-mono text-xs leading-5">{x}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  );
}
